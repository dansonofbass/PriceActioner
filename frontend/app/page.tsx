import StandaloneWorkspace from "@/components/StandaloneWorkspace";
import MarketQueryProvider from "@/components/MarketQueryProvider";
export default function Home() {
  return (
    <MarketQueryProvider>
      <StandaloneWorkspace />
    </MarketQueryProvider>
  );
}
