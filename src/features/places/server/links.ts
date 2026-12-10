import "server-only";

import type postgres from "postgres";
import { z } from "zod";

import { getSqlClient } from "@/db/client";
import { requireCapability, type Actor } from "@/features/auth/permissions";
import {
  maximumLinkLabelLength,
  maximumLinksPerPlace,
  maximumLinkTitleLength,
  type LinkLabelOption,
  type PlaceLinkDisplay,
  type PlaceLinkValue,
  withHttps,
} from "@/features/places/links";
import { isSafePublicHttpsUrl } from "@/features/places/server/urls";

type Transaction = postgres.TransactionSql<Record<string, never>>;
type Database = ReturnType<typeof getSqlClient> | Transaction;

const compact = (value: string) => value.trim().replace(/\s+/g, " ");

export const linkLabelNameSchema = z
  .string()
  .transform(compact)
  .pipe(
    z
      .string()
      .min(1, "Enter a label")
      .max(
        maximumLinkLabelLength,
        `Labels must be ${maximumLinkLabelLength} characters or fewer`,
      ),
  );

const placeLinkSchema = z
  .object({
    label: z
      .string()
      .nullish()
      .transform((value) => (value ? compact(value) : null))
      .pipe(
        z
          .string()
          .max(
            maximumLinkLabelLength,
            `Labels must be ${maximumLinkLabelLength} characters or fewer`,
          )
          .nullable(),
      ),
    labelId: z
      .uuid()
      .nullish()
      .transform((value) => value ?? null),
    title: z
      .string()
      .nullish()
      .transform((value) => (value ? compact(value) : null))
      .pipe(
        z
          .string()
          .max(
            maximumLinkTitleLength,
            `Link titles must be ${maximumLinkTitleLength} characters or fewer`,
          )
          .nullable(),
      ),
    url: z
      .string()
      .transform(withHttps)
      .pipe(
        z
          .string()
          .max(2048, "Link URLs must be 2,048 characters or fewer")
          .refine(
            isSafePublicHttpsUrl,
            "Links must be public HTTPS URLs without embedded credentials",
          ),
      ),
  })
  .refine((link) => Boolean(link.labelId || link.label), {
    message: "Choose a label for every link",
  })
  .transform((link): PlaceLinkValue => ({
    label: link.labelId ? null : link.label,
    labelId: link.labelId,
    title: link.title,
    url: link.url,
  }));

export const placeLinksSchema = z
  .array(placeLinkSchema)
  .max(
    maximumLinksPerPlace,
    `A place can have up to ${maximumLinksPerPlace} links`,
  );

/** Reads the JSON-encoded `links` form field; malformed input fails validation. */
export function linksFromFormData(formData: FormData): unknown {
  const value = formData.get("links");
  if (typeof value !== "string" || value.trim() === "") return [];
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

export class PlaceLinkError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PlaceLinkError";
  }
}

/** Labels offered in the link dropdown. */
export async function listActiveLinkLabels() {
  return getSqlClient()<LinkLabelOption[]>`
    select id, name from link_labels where is_active order by lower(name)
  `;
}

export async function listPlaceLinks(database: Database, placeId: string) {
  return (database as Transaction)<PlaceLinkDisplay[]>`
    select link.label_id as "labelId",
           case when link.label_id is null then link.label end as label,
           link.url,
           link.title,
           coalesce(label.name, link.label) as "labelName"
      from place_links link
      left join link_labels label on label.id = link.label_id
     where link.place_id = ${placeId} and link.type = 'other'
     order by link.display_order, link.created_at, link.id
  `;
}

/** Adds display names to stored link values (such as a proposal snapshot). */
export async function describeLinks(
  database: Database,
  links: PlaceLinkValue[],
): Promise<PlaceLinkDisplay[]> {
  const ids = [...new Set(links.flatMap(({ labelId }) => labelId ?? []))];
  const rows = ids.length
    ? await (database as Transaction)<LinkLabelOption[]>`
        select id, name from link_labels where id in ${(database as Transaction)(ids)}
      `
    : [];
  const names = new Map(rows.map(({ id, name }) => [id, name]));
  return links.map((link) => ({
    ...link,
    labelName: (link.labelId ? names.get(link.labelId) : link.label) ?? "Link",
  }));
}

/**
 * Normalizes link labels before storage. Custom text that matches a shared
 * label (ignoring case) uses that label. Otherwise, when `share` is set (an
 * administrator is saving), the text becomes a new shared label; when it is
 * not, the text stays private to the link until an administrator approves it.
 */
export async function resolveLinkLabels(
  transaction: Transaction,
  links: PlaceLinkValue[],
  options: { actorId: string; share: boolean },
) {
  const resolved: PlaceLinkValue[] = [];
  for (const link of links) {
    if (link.labelId) {
      const [label] = await transaction<{ id: string }[]>`
        select id from link_labels where id = ${link.labelId}
      `;
      if (!label) throw new PlaceLinkError("Choose a label from the list");
      resolved.push(link);
      continue;
    }
    const name = link.label ?? "";
    const [existing] = await transaction<{ id: string }[]>`
      select id from link_labels where lower(name) = lower(${name})
    `;
    if (existing) {
      resolved.push({ ...link, label: null, labelId: existing.id });
    } else if (options.share) {
      const [created] = await transaction<{ id: string }[]>`
        insert into link_labels (name, created_by_user_id)
        values (${name}, ${options.actorId})
        returning id
      `;
      if (!created) throw new Error("Label creation did not return a record");
      await transaction`
        insert into audit_events (actor_type, actor_user_id, action, target_type, target_id)
        values ('user', ${options.actorId}, 'link_label.created', 'link_label', ${created.id})
      `;
      resolved.push({ ...link, label: null, labelId: created.id });
    } else {
      resolved.push(link);
    }
  }
  return resolved;
}

/** Replaces a place's labelled links, keeping the official website and map listing. */
export async function replaceLabelledLinks(
  transaction: Transaction,
  placeId: string,
  links: PlaceLinkValue[],
  options: { actorId: string; share: boolean },
) {
  const resolved = await resolveLinkLabels(transaction, links, options);
  await transaction`
    delete from place_links where place_id = ${placeId} and type = 'other'
  `;
  for (const [index, link] of resolved.entries()) {
    await transaction`
      insert into place_links (place_id, type, url, label_id, label, title, display_order)
      values (${placeId}, 'other', ${link.url}, ${link.labelId}, ${link.label}, ${link.title}, ${index})
    `;
  }
}

/** Promotes a place's custom link labels to shared labels on approval. */
export async function shareCustomLinkLabels(
  transaction: Transaction,
  placeId: string,
  actorId: string,
) {
  const links = await listPlaceLinks(transaction, placeId);
  if (links.every(({ labelId }) => labelId)) return;
  await replaceLabelledLinks(transaction, placeId, links, {
    actorId,
    share: true,
  });
}

export interface ManagedLinkLabel {
  id: string;
  isActive: boolean;
  linkCount: number;
  name: string;
  /** Change proposals awaiting review whose links use the label. */
  pendingProposalCount: number;
}

export async function listManagedLinkLabels(actor: Actor) {
  requireCapability(actor, "taxonomy.manage");
  return getSqlClient()<ManagedLinkLabel[]>`
    select label.id, label.name, label.is_active as "isActive",
           count(link.id)::integer as "linkCount",
           (select count(*)::integer
              from place_change_proposals proposal
             where proposal.status = 'pending_review'
               and proposal.proposed_values -> 'links'
                   @> jsonb_build_array(jsonb_build_object('labelId', label.id::text))
           ) as "pendingProposalCount"
      from link_labels label
      left join place_links link on link.label_id = label.id
     group by label.id
     order by lower(label.name)
  `;
}

export async function renameLinkLabel(
  actor: Actor,
  labelId: string,
  rawName: string,
) {
  requireCapability(actor, "taxonomy.manage");
  const name = linkLabelNameSchema.parse(rawName);
  await getSqlClient().begin(async (transaction) => {
    const [duplicate] = await transaction<{ id: string }[]>`
      select id from link_labels where lower(name) = lower(${name}) and id <> ${labelId}
    `;
    if (duplicate) throw new PlaceLinkError("That label already exists");
    const result = await transaction`
      update link_labels set name = ${name}, updated_at = now() where id = ${labelId}
    `;
    if (!result.count) throw new PlaceLinkError("Label not found");
    await transaction`
      insert into audit_events (actor_type, actor_user_id, action, target_type, target_id)
      values ('user', ${actor.id}, 'link_label.renamed', 'link_label', ${labelId})
    `;
  });
}

export async function setLinkLabelActive(
  actor: Actor,
  labelId: string,
  isActive: boolean,
) {
  requireCapability(actor, "taxonomy.manage");
  await getSqlClient().begin(async (transaction) => {
    const result = await transaction`
      update link_labels set is_active = ${isActive}, updated_at = now() where id = ${labelId}
    `;
    if (!result.count) throw new PlaceLinkError("Label not found");
    await transaction`
      insert into audit_events (actor_type, actor_user_id, action, target_type, target_id)
      values ('user', ${actor.id}, ${isActive ? "link_label.shown" : "link_label.hidden"}, 'link_label', ${labelId})
    `;
  });
}

/**
 * Deletes a label nothing uses: no place links, including drafts and
 * submissions, and no change proposal awaiting review. Labels in use can
 * only be hidden.
 */
export async function deleteLinkLabel(actor: Actor, labelId: string) {
  requireCapability(actor, "taxonomy.manage");
  await getSqlClient().begin(async (transaction) => {
    const [label] = await transaction<
      { links: number; name: string; proposals: number }[]
    >`
      select label.name,
             (select count(*)::integer from place_links where label_id = label.id) as links,
             (select count(*)::integer
                from place_change_proposals proposal
               where proposal.status = 'pending_review'
                 and proposal.proposed_values -> 'links'
                     @> jsonb_build_array(jsonb_build_object('labelId', label.id::text))
             ) as proposals
        from link_labels label
       where label.id = ${labelId}
         for update
    `;
    if (!label) throw new PlaceLinkError("Label not found");
    if (label.links || label.proposals) {
      throw new PlaceLinkError("Only labels that no link uses can be deleted");
    }
    await transaction`delete from link_labels where id = ${labelId}`;
    await transaction`
      insert into audit_events (actor_type, actor_user_id, action, target_type, target_id, metadata)
      values ('user', ${actor.id}, 'link_label.deleted', 'link_label', ${labelId},
              jsonb_build_object('name', ${label.name}::text))
    `;
  });
}
