import { createBrowserRouter, Navigate, type RouteObject } from "react-router";

import { AppShell } from "./components/AppShell";
import { RequireWallet } from "./components/RequireWallet";
import { ComingSoonPage } from "./pages/ComingSoonPage";
import { ProfileIndexPage } from "./pages/ProfileIndexPage";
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
          { path: "profile", element: <ProfileIndexPage /> },
          { path: "profile/:address", element: <ProfilePage /> },
        ],
      },
      { path: "*", element: <Navigate to="/" replace /> },
    ],
  },
];

export const router = createBrowserRouter(routes);
