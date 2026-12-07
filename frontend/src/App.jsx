import { useRoute } from "./router";
import HomePage from "./pages/HomePage";
import TrackPage from "./pages/TrackPage";
import DispatchPage from "./pages/DispatchPage";
import DriverPage from "./pages/DriverPage";

export default function App() {
  const route = useRoute();
  switch (route.name) {
    case "track":
      return <TrackPage key={route.id} id={route.id} />;
    case "dispatch":
      return <DispatchPage />;
    case "driver":
      return <DriverPage />;
    default:
      return <HomePage />;
  }
}
