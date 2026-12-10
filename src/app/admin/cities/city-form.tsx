"use client";

import { useActionState, useEffect, useRef, useState } from "react";

import { FeedbackBanner } from "@/components/ui/feedback-banner";
import { initialTaxonomyActionState } from "@/features/taxonomy/action-state";
import type { Country } from "@/features/taxonomy/countries";
import { usStates } from "@/features/taxonomy/us-states";

import { createCityAction, updateCityAction } from "./actions";

function FieldError({ id, message }: { id: string; message?: string }) {
  return message ? (
    <p className="field-error" id={id}>
      {message}
    </p>
  ) : null;
}

// Country names come from the server as props. Computing them here with
// Intl.DisplayNames would differ between Node and the browser (for example
// "Falkland Islands" vs "Falkland Islands (Islas Malvinas)"), which breaks
// hydration and resets the form.
/**
 * Adds a city, or edits `city` when one is given. Editing keeps the saved
 * values in the form after a successful save.
 */
export function CityForm({
  city,
  countries,
}: {
  city?: {
    countryCode: string | null;
    id: string;
    name: string;
    region: string | null;
  };
  countries: Country[];
}) {
  const [state, action, pending] = useActionState(
    city ? updateCityAction : createCityAction,
    initialTaxonomyActionState,
  );
  const formRef = useRef<HTMLFormElement>(null);
  const initialCountry = city?.countryCode ?? "US";
  const [countryCode, setCountryCode] = useState(initialCountry);
  // A state only applies to the country it was chosen for.
  const initialRegion =
    countryCode === initialCountry ? (city?.region ?? "") : "";

  useEffect(() => {
    if (!city && state.status === "success") formRef.current?.reset();
  }, [city, state.revision, state.status]);

  return (
    <form
      action={action}
      className="taxonomy-form"
      onReset={() => setCountryCode(initialCountry)}
      ref={formRef}
    >
      {city ? <input name="cityId" type="hidden" value={city.id} /> : null}
      <div className="taxonomy-form__heading">
        <div>
          <h2>{city ? "Edit city" : "Add a city"}</h2>
        </div>
        <p>City, region, and country together must be unique.</p>
      </div>
      {state.message ? (
        <FeedbackBanner tone={state.status === "success" ? "success" : "error"}>
          {state.message}
        </FeedbackBanner>
      ) : null}
      <div className="form-grid form-grid--three">
        <div className="form-field">
          <label htmlFor="city-name">City name</label>
          <input
            aria-describedby={
              state.fieldErrors.name ? "city-name-error" : undefined
            }
            aria-invalid={Boolean(state.fieldErrors.name)}
            autoComplete="off"
            data-1p-ignore="true"
            defaultValue={city?.name}
            id="city-name"
            maxLength={160}
            name="name"
            required
          />
          <FieldError id="city-name-error" message={state.fieldErrors.name} />
        </div>
        <div className="form-field">
          <label htmlFor="city-region">
            {countryCode === "US" ? "State" : "State or region"}
          </label>
          {countryCode === "US" ? (
            <select
              aria-describedby={
                state.fieldErrors.region ? "city-region-error" : undefined
              }
              aria-invalid={Boolean(state.fieldErrors.region)}
              autoComplete="off"
              data-1p-ignore="true"
              defaultValue={initialRegion}
              id="city-region"
              key="us-state"
              name="region"
              required
            >
              <option value="">Select a state</option>
              {usStates.map((state) => (
                <option key={state.code} value={state.name}>
                  {state.name} ({state.code})
                </option>
              ))}
            </select>
          ) : (
            <input
              aria-describedby={
                state.fieldErrors.region ? "city-region-error" : undefined
              }
              aria-invalid={Boolean(state.fieldErrors.region)}
              autoComplete="off"
              data-1p-ignore="true"
              defaultValue={initialRegion}
              id="city-region"
              key="international-region"
              maxLength={160}
              name="region"
            />
          )}
          <FieldError
            id="city-region-error"
            message={state.fieldErrors.region}
          />
        </div>
        <div className="form-field">
          <label htmlFor="city-country">Country</label>
          <select
            aria-describedby={
              state.fieldErrors.countryCode ? "city-country-error" : undefined
            }
            aria-invalid={Boolean(state.fieldErrors.countryCode)}
            autoComplete="off"
            data-1p-ignore="true"
            id="city-country"
            name="countryCode"
            // Uncontrolled, so a form reset (React resets the form after
            // each save) returns it to the saved country; the state only
            // tracks the choice to switch the region field.
            defaultValue={initialCountry}
            onChange={(event) => setCountryCode(event.target.value)}
            required
          >
            <option value="">Select a country</option>
            {countries.map((country) => (
              <option key={country.code} value={country.code}>
                {country.name}
              </option>
            ))}
          </select>
          <FieldError
            id="city-country-error"
            message={state.fieldErrors.countryCode}
          />
        </div>
      </div>
      <div className="taxonomy-form__actions">
        <button className="button-primary" disabled={pending} type="submit">
          {city
            ? pending
              ? "Saving city…"
              : "Save city"
            : pending
              ? "Adding city…"
              : "Add city"}
        </button>
      </div>
    </form>
  );
}
