import { createRoot } from "react-dom/client";
import { AppRoot } from "./app-root";

const container = document.getElementById("app-root");
if (container !== null) {
  createRoot(container).render(<AppRoot />);
}
