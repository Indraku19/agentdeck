import React from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import "./styles/tokens.css";
import "./styles/base.css";
import "./styles/board.css";
import "./styles/drawer.css";
import "./styles/context.css";
import "./styles/accounts.css";
import "./styles/room.css";
import "./styles/workflow.css";
import "./styles/docs.css";
import "./styles/modals.css";
import "./styles/layout.css";
import "./styles/studio.css";

createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
