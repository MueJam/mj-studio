import { createRoot } from "react-dom/client";
import { StudioRoot } from "./studio-root";

const container = document.getElementById("studio-root");
if (container !== null) {
  createRoot(container).render(<StudioRoot />);
}
