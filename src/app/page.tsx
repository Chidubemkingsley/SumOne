import { Dashboard } from "@/components/dashboard";
import { getPublicRuntimeConfig } from "@/lib/config";

export default function Home() {
  const publicConfig = getPublicRuntimeConfig();
  return <Dashboard publicConfig={publicConfig} />;
}
