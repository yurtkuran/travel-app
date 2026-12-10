"use client";

import {
  placeProfileLinks,
  profileInputPattern,
} from "@/features/places/links";
import { urlInputProps } from "@/features/places/url-input";
import { useUnsavedChanges } from "@/components/forms/use-unsaved-changes";
import type { ManagedPlace } from "@/features/places/server/management";
import type {
  CategoryListItem,
  CityListItem,
} from "@/features/taxonomy/server/taxonomy";
export function PlaceForm({
  action,
  categories,
  cities,
  place,
  submitLabel,
}: {
  action: (formData: FormData) => void | Promise<void>;
  categories: CategoryListItem[];
  cities: CityListItem[];
  place?: ManagedPlace;
  submitLabel: string;
}) {
  const { formProps } = useUnsavedChanges();

  return (
    <form action={action} className="taxonomy-form" {...formProps}>
      <input name="placeId" type="hidden" value={place?.id} />
      <div className="form-grid form-grid--two">
        <div className="form-field">
          <label htmlFor="place-name">Place name</label>
          <input
            id="place-name"
            maxLength={160}
            name="name"
            required
            defaultValue={place?.name}
          />
        </div>
        <div className="form-field">
          <label htmlFor="place-type">Type or cuisine</label>
          <input
            id="place-type"
            maxLength={120}
            name="typeLabel"
            defaultValue={place?.typeLabel ?? ""}
          />
        </div>
        <div className="form-field">
          <label htmlFor="place-city">City</label>
          <select
            id="place-city"
            name="cityId"
            required
            defaultValue={place?.cityId ?? ""}
          >
            <option disabled value="">
              Select city
            </option>
            {cities
              .filter(({ isActive }) => isActive)
              .map((city) => (
                <option key={city.id} value={city.id}>
                  {city.name}
                  {city.region ? `, ${city.region}` : ""}, {city.country}
                </option>
              ))}
          </select>
        </div>
        <div className="form-field">
          <label htmlFor="place-category">Category</label>
          <select
            id="place-category"
            name="categoryId"
            required
            // An inactive category, such as the import placeholder, is not
            // an option, so the admin must choose one before saving.
            defaultValue={
              categories.some(
                ({ id, isActive }) => id === place?.categoryId && isActive,
              )
                ? place?.categoryId
                : ""
            }
          >
            <option disabled value="">
              Select category
            </option>
            {categories
              .filter(({ isActive }) => isActive)
              .map((category) => (
                <option key={category.id} value={category.id}>
                  {category.name}
                </option>
              ))}
          </select>
        </div>
        <div className="form-field form-grid__wide">
          <label htmlFor="place-description">Description</label>
          <textarea
            id="place-description"
            maxLength={5000}
            name="description"
            rows={4}
            defaultValue={place?.description ?? ""}
          />
        </div>
        <div className="form-grid form-grid--two form-grid--address form-grid__wide">
          <div className="form-field">
            <label htmlFor="place-address">Address</label>
            <input
              id="place-address"
              maxLength={200}
              name="streetAddress"
              defaultValue={place?.streetAddress ?? ""}
            />
          </div>
          <div className="form-field">
            <label htmlFor="place-address-two">Address Line 2</label>
            <input
              id="place-address-two"
              maxLength={120}
              name="addressLine2"
              defaultValue={place?.addressLine2 ?? ""}
            />
          </div>
          <div className="form-field">
            <div className="form-field__label-row">
              <label htmlFor="place-address-city">Address city</label>
              <small id="place-address-city-hint">
                Leave blank if the same as City.
              </small>
            </div>
            <input
              aria-describedby="place-address-city-hint"
              id="place-address-city"
              maxLength={120}
              name="addressCity"
              defaultValue={place?.addressCity ?? ""}
            />
          </div>
          <div className="form-field">
            <label htmlFor="place-postal">Postal code</label>
            <input
              id="place-postal"
              maxLength={32}
              name="postalCode"
              defaultValue={place?.postalCode ?? ""}
            />
          </div>
        </div>
        <div className="form-field">
          <label htmlFor="place-phone">Phone</label>
          <input
            id="place-phone"
            maxLength={50}
            name="phone"
            defaultValue={place?.phone ?? ""}
          />
        </div>
        <div className="form-field">
          <label htmlFor="place-website">Official website</label>
          <input
            id="place-website"
            maxLength={2048}
            name="officialWebsite"
            placeholder="www.example.com"
            {...urlInputProps}
            defaultValue={place?.officialWebsite ?? ""}
          />
        </div>
        <div className="form-field">
          <div className="form-field__label-row">
            <label htmlFor="place-map-listing">Map listing</label>
            <small id="place-map-listing-hint">
              Links must use public HTTPS URLs.
            </small>
          </div>
          <input
            aria-describedby="place-map-listing-hint"
            id="place-map-listing"
            maxLength={2048}
            name="mapListing"
            placeholder="maps.example.com/place"
            {...urlInputProps}
            defaultValue={place?.mapListing ?? ""}
          />
        </div>
        {placeProfileLinks.map(({ domain, key, label, placeholder }) => (
          <div className="form-field" key={key}>
            <label htmlFor={`place-${key}`}>{label}</label>
            <input
              id={`place-${key}`}
              maxLength={2048}
              name={key}
              pattern={profileInputPattern(domain)}
              placeholder={placeholder}
              title={`Enter a ${label} address, such as ${placeholder}`}
              {...urlInputProps}
              defaultValue={place?.[key] ?? ""}
            />
          </div>
        ))}
      </div>
      <div className="taxonomy-form__actions">
        <button className="button-primary button-save" type="submit">
          {submitLabel}
        </button>
      </div>
    </form>
  );
}
