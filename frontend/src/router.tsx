import { createBrowserRouter, Navigate, type RouteObject } from "react-router";

import { AppShell } from "./components/layout/AppShell";
import { RequireWallet } from "./components/layout/RequireWallet";
import { AdminPage } from "./pages/AdminPage";
import { BountyListPage } from "./pages/BountyListPage";
import { BountyPage } from "./pages/BountyPage";
import { CreateBountyPage } from "./pages/CreateBountyPage";
import { HomePage } from "./pages/HomePage";
import { ProfilePage } from "./pages/ProfilePage";
import { ShopPage } from "./pages/ShopPage";

export const routes: RouteObject[] = [
  {
    path: "/",
    element: <AppShell />,
    children: [
      { index: true, element: <HomePage /> },
      { path: "bounties", element: <BountyListPage /> },
      { path: "bounties/:id", element: <BountyPage /> },
      {
        element: <RequireWallet />,
        children: [
          { path: "shop", element: <ShopPage /> },
          { path: "profile", element: <ProfilePage /> },
          { path: "admin", element: <AdminPage /> },
          { path: "bounties/new", element: <CreateBountyPage /> },
          // Old links had the address in the URL: the profile is now always the connected wallet's.
          { path: "profile/*", element: <Navigate to="/profile" replace /> },
        ],
      },
      { path: "*", element: <Navigate to="/" replace /> },
    ],
  },
];

export const router = createBrowserRouter(routes);
