import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { inject } from "@vercel/analytics";
import App from "./App";
import { IS_NATIVE_BUILD } from "./weather/apiBase";
import "./styles.css";

// Website visit statistics only. The apps do not send them (the stores' privacy forms stay simpler, and the call would have nowhere to go).
if (!IS_NATIVE_BUILD) inject();

const root = document.getElementById("root");
if (!root) throw new Error("Missing #root element");

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
