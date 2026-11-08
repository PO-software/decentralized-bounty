import { createBrowserRouter, Navigate, type RouteObject } from "react-router";

import { AppShell } from "./components/AppShell";
import { ComingSoonPage } from "./pages/ComingSoonPage";
import { ShopPage } from "./pages/ShopPage";

export const routes: RouteObject[] = [
  {
    path: "/",
    element: <AppShell />,
    children: [
      { index: true, element: <ComingSoonPage /> },
      { path: "shop", element: <ShopPage /> },
      { path: "profile", element: <p>profile</p> },
      { path: "profile/:address", element: <p>profile</p> },
      { path: "*", element: <Navigate to="/" replace /> },
    ],
  },
];

export const router = createBrowserRouter(routes);
