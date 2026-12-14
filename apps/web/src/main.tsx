/// <reference types="vite/client" />
import { createRoot } from "react-dom/client";
import { AccountForm } from "./features/account/account-form.tsx";
import { ConfirmEmail } from "./features/account/confirm-email.tsx";
import { PrivateScreen } from "./features/account/private-screen.tsx";
import { TripDetails } from "./features/trips/trip-details.tsx";
import { NewTrip } from "./features/trips/new-trip.tsx";
import { GuestPlan } from "./features/trips/guest-plan.tsx";
import "@fontsource/inter/cyrillic-400.css";
import "@fontsource/inter/cyrillic-600.css";
import "@fontsource/inter/cyrillic-700.css";
import "@fontsource/inter/latin-400.css";
import "@fontsource/inter/latin-600.css";
import "@fontsource/inter/latin-700.css";
import "./shared/account.css";
import "./shared/travel.css";

const logo = new URL("../../../lab/lab6/images/logo.svg", import.meta.url).href;
const path = window.location.pathname;
const tripPage = /^\/trips\/([^/]+)$/.exec(path);
const sharedPage = /^\/shared\/([^/]+)$/.exec(path);
const wide = path === "/trips" || Boolean(tripPage || sharedPage);
const token = path === "/confirm-email" ? new URLSearchParams(window.location.hash.slice(1)).get("token") : null;
if (path === "/confirm-email" && window.location.hash) {
  window.history.replaceState(null, "", "/confirm-email");
}

function page() {
  switch (path) {
    case "/register":
      return <AccountForm mode="register" />;
    case "/confirm-email":
      return <ConfirmEmail token={token} />;
    case "/trips":
      return <PrivateScreen />;
    case "/trips/new":
      return <NewTrip />;
    default:
      if (tripPage) return <TripDetails tripId={tripPage[1]} />;
      if (sharedPage) return <GuestPlan token={sharedPage[1]} />;
      return <AccountForm mode="login" />;
  }
}

createRoot(document.getElementById("root")!).render(
  <main className={wide ? "account-layout trip-layout" : "account-layout"}>
    <div className={wide ? "account-panel trip-shell" : "account-panel"}>
      <img className="account-brand" src={logo} alt="GO Russia" width="144" height="40" />
      {page()}
    </div>
  </main>,
);
