import { useRoute } from "./router";
import HomePage from "./pages/HomePage";
import TrackPage from "./pages/TrackPage";
import HospitalPage from "./pages/HospitalPage";
import AmbulancePage from "./pages/AmbulancePage";

export default function App() {
  const route = useRoute();
  switch (route.name) {
    case "track":
      return <TrackPage key={route.id} id={route.id} />;
    case "hospital":
      return <HospitalPage />;
    case "ambulance":
      return <AmbulancePage code={route.code} />;
    default:
      return <HomePage />;
  }
}
