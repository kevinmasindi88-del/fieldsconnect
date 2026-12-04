import { getSupabaseBrowserClient } from "@/lib/supabase/browser";

// Download within the authenticated session; never navigate to a storage URL.
export async function downloadLibraryFile(resource: {
  storage_bucket: string | null;
  storage_path: string | null;
  file_name: string | null;
  title: string;
}) {
  if (resource.storage_bucket !== "library-documents" || !resource.storage_path) {
    throw new Error("This file is unavailable.");
  }
  const { data, error } = await getSupabaseBrowserClient().storage
    .from("library-documents")
    .download(resource.storage_path);
  if (error || !data) {
    throw new Error("Unable to download this file. Check your access and try again.");
  }
  const url = URL.createObjectURL(data);
  const link = window.document.createElement("a");
  link.href = url;
  link.download = resource.file_name || resource.title || "Library file";
  try {
    window.document.body.appendChild(link);
    link.click();
  } finally {
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
  }
}
