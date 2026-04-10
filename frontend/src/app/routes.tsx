import { createBrowserRouter, Outlet } from "react-router";
import { AppProvider } from "./context/AppContext";
import { Sidebar } from "./components/Sidebar";
import { Dashboard } from "./pages/Dashboard";
import { ControlPanel } from "./pages/ControlPanel";

function Root() {
  return (
    <AppProvider>
      <div className="flex min-h-screen bg-[#0a0c10]">
        <Sidebar />
        <Outlet />
      </div>
    </AppProvider>
  );
}

function NotFound() {
  return (
    <div className="flex-1 flex items-center justify-center text-[#4a5568]">
      <p>Page not found.</p>
    </div>
  );
}

export const router = createBrowserRouter([
  {
    path: "/",
    Component: Root,
    children: [
      { index: true, Component: Dashboard },
      { path: "control", Component: ControlPanel },
      { path: "*", Component: NotFound },
    ],
  },
]);
