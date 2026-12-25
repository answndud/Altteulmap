import { Screen } from "@/client/components/Screen";
import { PlaceSubmitForm } from "@/features/submission/place-submit-form";

export function SubmitRoute() {
  return (
    <Screen width="wide">
      <PlaceSubmitForm />
    </Screen>
  );
}
