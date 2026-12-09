import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (path: string) => readFileSync(path, "utf8");
const config = JSON.parse(read("mobile/capacitor.config.json")) as { appId: string; appName: string; webDir: string };

describe("native app projects (mobile/)", () => {
  it("uses one app id everywhere, so the stores and the projects agree", () => {
    const id = config.appId;
    expect(id).toMatch(/^[a-z][a-z0-9]*(\.[a-z][a-z0-9]*)+$/);
    expect(read("mobile/android/app/build.gradle")).toContain(`applicationId "${id}"`);
    expect(read("mobile/ios/App/App.xcodeproj/project.pbxproj")).toContain(`PRODUCT_BUNDLE_IDENTIFIER = ${id};`);
    expect(read("mobile/android/app/src/main/res/values/strings.xml")).toContain(`>${id}<`);
    expect(existsSync(`mobile/android/app/src/main/java/${id.replaceAll(".", "/")}/MainActivity.java`)).toBe(true);
  });

  it("is called PIAF, by mastercoder0912, on both platforms", () => {
    expect(config.appName).toBe("PIAF");
    expect(read("mobile/android/app/src/main/res/values/strings.xml")).toContain('<string name="app_name">PIAF</string>');
    expect(read("mobile/ios/App/App/Info.plist")).toMatch(/<key>CFBundleDisplayName<\/key>\s*<string>PIAF<\/string>/);
    expect(JSON.parse(read("package.json")).author).toBe("mastercoder0912");
    expect(JSON.parse(read("mobile/package.json")).author).toBe("mastercoder0912");
  });

  it("packages the native bundle, not the website bundle", () => {
    expect(config.webDir).toBe("../dist-native");
    expect(read("vite.config.ts")).toContain('"dist-native"');
  });

  it("asks for location only in the ways the 'Use my location' button needs", () => {
    const plist = read("mobile/ios/App/App/Info.plist");
    expect(plist).toMatch(/<key>NSLocationWhenInUseUsageDescription<\/key>\s*<string>[^<]{20,}<\/string>/);
    expect(plist).not.toContain("NSLocationAlways");
    const manifest = read("mobile/android/app/src/main/AndroidManifest.xml");
    expect(manifest).toContain("android.permission.ACCESS_COARSE_LOCATION");
    expect(manifest).toContain("android.permission.ACCESS_FINE_LOCATION");
    expect(manifest).not.toContain("ACCESS_BACKGROUND_LOCATION");
  });

  it("the App Store icon is 1024 px square with no transparency (the store rejects alpha)", () => {
    const png = readFileSync("mobile/ios/App/App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png");
    expect(png.subarray(1, 4).toString()).toBe("PNG");
    expect(png.readUInt32BE(16)).toBe(1024);
    expect(png.readUInt32BE(20)).toBe(1024);
    const colorType = png[25];
    expect([0, 2]).toContain(colorType); // 0 = grey, 2 = RGB; 4 and 6 carry an alpha channel
  });

  it("keeps build output and installed tools out of git", () => {
    const ignore = read(".gitignore");
    expect(ignore).toMatch(/^dist-native$/m);
    expect(ignore).toMatch(/^mobile\/node_modules$/m);
  });
});
