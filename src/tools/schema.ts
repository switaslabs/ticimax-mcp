/**
 * Katalog tiplerinden MCP araçları için JSON Schema üretimi.
 * ticimax-mcp · Switas Consultancy (https://switas.com)
 */
import type { Catalog, Field } from "../catalog.js";
import type { JsonSchema } from "./types.js";

const INTS = new Set(["int", "long", "short", "byte", "unsignedByte", "unsignedShort", "unsignedInt", "unsignedLong"]);

export function typeSchema(catalog: Catalog, service: string, ref: string, depth = 2, seen = new Set<string>()): JsonSchema {
  const [pfx, local] = ref.split(":") as [string, string];
  if (pfx === "xs" || pfx === "ser") {
    if (INTS.has(local)) return { type: "integer" };
    if (["decimal", "double", "float"].includes(local)) return { type: "number" };
    if (local === "boolean") return { type: "boolean" };
    if (local === "dateTime") return { type: "string", description: "yyyy-MM-dd ya da yyyy-MM-ddTHH:mm:ss" };
    if (local === "guid") return { type: "string", format: "uuid" };
    return { type: "string" };
  }
  const t = catalog.type(service, ref);
  if (!t) return {};
  if (t.kind === "enum") return t.flags ? { type: "array", items: { type: "string", enum: t.values } } : { type: "string", enum: t.values };
  if (t.kind === "array") return { type: "array", items: typeSchema(catalog, service, t.item.type, depth, seen) };
  if (depth <= 0 || seen.has(ref)) return { type: "object", description: `${local} (alanlar için ticimax_describe_operation)` };
  const next = new Set(seen).add(ref);
  const properties: Record<string, JsonSchema> = {};
  for (const f of catalog.fields(service, ref)) properties[f.name] = fieldSchema(catalog, service, f, depth - 1, next);
  return { type: "object", title: local, properties, additionalProperties: false };
}

export function fieldSchema(catalog: Catalog, service: string, f: Field, depth = 2, seen = new Set<string>()): JsonSchema {
  const s = typeSchema(catalog, service, f.type, depth, seen);
  return f.nillable && s.type && typeof s.type === "string" ? { ...s, type: [s.type, "null"] } : s;
}
