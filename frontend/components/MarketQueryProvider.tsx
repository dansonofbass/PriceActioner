"use client";
import { useState, type ReactNode } from "react";
import { QueryClientProvider } from "@tanstack/react-query";
import { createMarketQueryClient } from "@/lib/market-queries";

export default function MarketQueryProvider({
  children,
}: {
  children: ReactNode;
}) {
  const [client] = useState(createMarketQueryClient);
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}
