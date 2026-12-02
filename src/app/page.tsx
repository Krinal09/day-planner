import { Planner } from "@/components/Planner";
import { CITIES } from "@/lib/cities";

export default function Home() {
  return <Planner cities={CITIES.map(({ id, name }) => ({ id, name }))} />;
}
