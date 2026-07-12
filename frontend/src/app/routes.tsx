import { createBrowserRouter, Navigate, Outlet } from "react-router";
import { AuthProvider, useAuth } from "./context/AuthContext";
import { AppProvider } from "./context/AppContext";
import { Sidebar } from "./components/Sidebar";
import { Dashboard } from "./pages/Dashboard";
import { ControlPanel } from "./pages/ControlPanel";
import { LoginPage } from "./pages/LoginPage";
import { AccountsPage } from "./pages/AccountsPage";

// Bảo vệ route: chưa đăng nhập → về /login
function ProtectedRoute() {
  const { isAuthenticated } = useAuth();
  if (!isAuthenticated) return <Navigate to="/login" replace />;
  return <Outlet />;
}

// Bảo vệ route admin only
function AdminRoute() {
  const { isAuthenticated, isAdmin } = useAuth();
  if (!isAuthenticated) return <Navigate to="/login" replace />;
  if (!isAdmin) return <Navigate to="/" replace />;
  return <Outlet />;
}

// Redirect về / nếu đã đăng nhập
function PublicRoute() {
  const { isAuthenticated } = useAuth();
  if (isAuthenticated) return <Navigate to="/" replace />;
  return <Outlet />;
}

function AppLayout() {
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

function Root() {
  return (
    <AuthProvider>
      <Outlet />
    </AuthProvider>
  );
}

export const router = createBrowserRouter([
  {
    path: "/",
    Component: Root,
    children: [
      // Public routes
      {
        Component: PublicRoute,
        children: [
          { path: "login", Component: LoginPage },
        ],
      },
      // Protected routes
      {
        Component: ProtectedRoute,
        children: [
          {
            Component: AppLayout,
            children: [
              { index: true, Component: Dashboard },
              { path: "control", Component: ControlPanel },
              { path: "*", Component: NotFound },
            ],
          },
        ],
      },
      // Admin-only routes
      {
        Component: AdminRoute,
        children: [
          {
            Component: AppLayout,
            children: [
              { path: "accounts", Component: AccountsPage },
            ],
          },
        ],
      },
    ],
  },
]);

