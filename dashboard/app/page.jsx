"use client";

import { Suspense } from "react";
import Dashboard from "../src/components/Dashboard";
import results from "../public/data/results.json";
import sfcForecasts from "../public/data/sfc_forecasts.json";

export default function Page() {
  return (
    <Suspense fallback={<p className="p-12 text-center text-slate-500">Loading...</p>}>
      <Dashboard data={results} forecasts={sfcForecasts} />
    </Suspense>
  );
}
