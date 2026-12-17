/**
 * /r with no handle (a truncated link) — nothing to open; go home rather
 * than show an unmatched-route screen.
 */
import { Redirect } from "expo-router";
import React from "react";

export default function LinkIndexRoute() {
  return <Redirect href="/" />;
}
