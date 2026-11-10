import { createBrowserRouter, Navigate, type RouteObject } from "react-router";

import { AppShell } from "./components/AppShell";
import { RequireWallet } from "./components/RequireWallet";
import { AdminPage } from "./pages/AdminPage";
import { ComingSoonPage } from "./pages/ComingSoonPage";
import { ProfilePage } from "./pages/ProfilePage";
import { ShopPage } from "./pages/ShopPage";

export const routes: RouteObject[] = [
  {
    path: "/",
    element: <AppShell />,
    children: [
      { index: true, element: <ComingSoonPage /> },
      {
        element: <RequireWallet />,
        children: [
          { path: "shop", element: <ShopPage /> },
          { path: "profile", element: <ProfilePage /> },
          { path: "admin", element: <AdminPage /> },
          // Old links had the address in the URL: the profile is now always the connected wallet's.
          { path: "profile/*", element: <Navigate to="/profile" replace /> },
        ],
      },
      { path: "*", element: <Navigate to="/" replace /> },
    ],
  },
];

export const router = createBrowserRouter(routes);
