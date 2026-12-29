/** One file into a delivery: in one request, or in pieces when it is large. */
import { api } from "../../api/client.ts";
import type { ApiResult } from "../../api/errors.ts";
import { sendInPieces } from "../../api/pieces.ts";
import type { DeliveryItem, ItemFields } from "../../api/production.ts";
import type { UploadOptions } from "../../api/upload.ts";
import { production } from "../query.ts";

/** A dropped connection should not cost more than this. The server takes 25 MB at once. */
export const AT_ONCE = 16 * 1024 * 1024;

export async function sendFile(
  orgId: string,
  deliveryId: string,
  file: File,
  fields: ItemFields,
  preview: Blob | null,
  options: UploadOptions = {},
): Promise<ApiResult<DeliveryItem>> {
  let added: ApiResult<DeliveryItem>;
  if (file.size <= AT_ONCE) {
    added = await production.deliveries.addItem(orgId, deliveryId, file, fields, options);
  } else {
    const sent = await sendInPieces(api.http, orgId, file, file.name.slice(0, 200), options);
    if (!sent.ok) return sent;
    added = await production.deliveries.addUploaded(orgId, deliveryId, sent.data, fields);
  }
  // Without its picture the file is still delivered.
  if (added.ok && preview && !added.data.has_preview)
    await production.deliveries.setPreview(orgId, deliveryId, added.data.id, preview);
  return added;
}
