import { useRef, useState } from "react";
import {
  Eye,
  FileText,
  Image as ImageIcon,
  Paperclip,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import {
  RAW_LOT_DOC_MAX_BYTES,
  RAW_LOT_DOC_MAX_PER_TYPE,
  RAW_LOT_DOC_TYPES,
  type RawLotDocType,
  type RawLotDocument,
  type RawMaterialLot,
} from "../types";
import {
  deleteRawLotDocument,
  fetchRawLotDocumentBlob,
  uploadRawLotDocument,
} from "../services/mesService";

/** Delivery Order, Invoice and Certificate of Analysis uploads (PDF / PNG / JPEG). */

export type PendingDocuments = Record<RawLotDocType, File[]>;

export function emptyPendingDocuments(): PendingDocuments {
  return { DO: [], INVOICE: [], COA: [] };
}

export function countPendingDocuments(p: PendingDocuments): number {
  return p.DO.length + p.INVOICE.length + p.COA.length;
}

const ACCEPT = ".pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg";

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function isAllowedFile(file: File): boolean {
  const type = file.type.toLowerCase();
  if (
    type === "application/pdf" ||
    type === "image/png" ||
    type === "image/jpeg"
  )
    return true;
  return /\.(pdf|png|jpe?g)$/i.test(file.name);
}

/** Checks files picked for one document type; returns the accepted files and any problems. */
function checkPicked(
  picked: File[],
  alreadyCount: number,
): { accepted: File[]; problems: string[] } {
  const accepted: File[] = [];
  const problems: string[] = [];
  for (const file of picked) {
    if (!isAllowedFile(file)) {
      problems.push(`${file.name}: only PDF, PNG or JPEG.`);
    } else if (file.size > RAW_LOT_DOC_MAX_BYTES) {
      problems.push(`${file.name}: larger than 10 MB.`);
    } else if (file.size === 0) {
      problems.push(`${file.name}: the file is empty.`);
    } else if (alreadyCount + accepted.length >= RAW_LOT_DOC_MAX_PER_TYPE) {
      problems.push(`${file.name}: at most ${RAW_LOT_DOC_MAX_PER_TYPE} files.`);
    } else {
      accepted.push(file);
    }
  }
  return { accepted, problems };
}

function FileTypeIcon({ name, mime }: { name: string; mime?: string }) {
  const isPdf = mime ? mime === "application/pdf" : /\.pdf$/i.test(name);
  return isPdf ? (
    <FileText className="w-3.5 h-3.5 shrink-0 text-red-600" />
  ) : (
    <ImageIcon className="w-3.5 h-3.5 shrink-0 text-sky-600" />
  );
}

function ChooseFilesButton({
  label,
  disabled,
  onPick,
}: {
  label: string;
  disabled?: boolean;
  onPick: (files: File[]) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  return (
    <>
      <input
        ref={inputRef}
        type="file"
        multiple
        accept={ACCEPT}
        className="hidden"
        aria-label={label}
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          e.target.value = "";
          if (files.length) onPick(files);
        }}
      />
      <button
        type="button"
        disabled={disabled}
        onClick={() => inputRef.current?.click()}
        className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-teal-800 border border-teal-700/60 rounded hover:bg-teal-50 disabled:opacity-40 disabled:hover:bg-transparent"
      >
        <Upload className="w-3 h-3" /> Choose files
      </button>
    </>
  );
}

/** Used in the Receive Raw Lot form: files are uploaded after the lot is saved. */
export function PendingDocumentsPicker({
  value,
  onChange,
}: {
  value: PendingDocuments;
  onChange: (next: PendingDocuments) => void;
}) {
  const [problems, setProblems] = useState<
    Partial<Record<RawLotDocType, string[]>>
  >({});
  return (
    <fieldset className="border border-slate-200 rounded-md p-3">
      <legend className="px-1 text-xs font-semibold text-slate-800">
        Documents <span className="font-normal text-slate-500">(optional)</span>
      </legend>
      <div className="space-y-3">
        {RAW_LOT_DOC_TYPES.map(({ type, label }) => {
          const files = value[type];
          return (
            <div key={type}>
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-slate-700">
                  {label}
                </span>
                <ChooseFilesButton
                  label={`Choose ${label} files`}
                  disabled={files.length >= RAW_LOT_DOC_MAX_PER_TYPE}
                  onPick={(picked) => {
                    const { accepted, problems: p } = checkPicked(
                      picked,
                      files.length,
                    );
                    setProblems((prev) => ({ ...prev, [type]: p }));
                    if (accepted.length)
                      onChange({ ...value, [type]: [...files, ...accepted] });
                  }}
                />
              </div>
              {files.length > 0 && (
                <ul className="mt-1 space-y-1">
                  {files.map((file, i) => (
                    <li
                      key={`${file.name}-${i}`}
                      className="flex items-center gap-2 text-[11px] text-slate-700 bg-slate-50 rounded px-2 py-1"
                    >
                      <FileTypeIcon name={file.name} mime={file.type} />
                      <span className="truncate flex-1" title={file.name}>
                        {file.name}
                      </span>
                      <span className="text-slate-400 tabular-nums">
                        {formatFileSize(file.size)}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          onChange({
                            ...value,
                            [type]: files.filter((_, j) => j !== i),
                          })
                        }
                        className="p-0.5 text-slate-400 hover:text-red-600"
                        aria-label={`Remove ${file.name}`}
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {(problems[type] ?? []).map((p) => (
                <div key={p} className="mt-1 text-[11px] text-red-700">
                  {p}
                </div>
              ))}
            </div>
          );
        })}
        <p className="text-[10px] text-slate-400">
          PDF, PNG or JPEG · up to 10 MB each · up to {RAW_LOT_DOC_MAX_PER_TYPE}{" "}
          files per type
        </p>
      </div>
    </fieldset>
  );
}

/** Opens a stored document in a new tab (PDF viewer or image). */
async function openDocument(
  doc: RawLotDocument,
  onError: (msg: string) => void,
) {
  // Open the tab first (inside the click), so the browser doesn't block it as a pop-up.
  const tab = window.open("", "_blank");
  try {
    const blob = await fetchRawLotDocumentBlob(doc.id);
    const url = URL.createObjectURL(blob);
    if (tab) {
      tab.location.href = url;
    } else {
      const a = document.createElement("a");
      a.href = url;
      a.download = doc.fileName;
      a.click();
    }
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  } catch (error) {
    tab?.close();
    onError(
      error instanceof Error ? error.message : "Could not open the document.",
    );
  }
}

/** View / add / delete the documents of a lot that is already received. */
export function RawLotDocumentsManager({
  lot,
  onNotify,
}: {
  lot: RawMaterialLot;
  onNotify: (msg: string) => void;
}) {
  const docs = lot.documents ?? [];
  const [busyType, setBusyType] = useState<RawLotDocType | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [problems, setProblems] = useState<
    Partial<Record<RawLotDocType, string[]>>
  >({});

  async function handleUpload(
    type: RawLotDocType,
    picked: File[],
    existing: number,
  ) {
    const { accepted, problems: p } = checkPicked(picked, existing);
    const failed = [...p];
    let uploaded = 0;
    setBusyType(type);
    for (const file of accepted) {
      try {
        await uploadRawLotDocument(lot.id, type, file);
        uploaded += 1;
      } catch (error) {
        failed.push(
          `${file.name}: ${error instanceof Error ? error.message : "upload failed."}`,
        );
      }
    }
    setBusyType(null);
    setProblems((prev) => ({ ...prev, [type]: failed }));
    if (uploaded > 0) {
      onNotify(
        `Uploaded ${uploaded} file${uploaded === 1 ? "" : "s"} to ${lot.lotNumber}.`,
      );
    }
  }

  async function handleDelete(doc: RawLotDocument) {
    try {
      await deleteRawLotDocument(doc.id);
      setConfirmDeleteId(null);
      onNotify(`Deleted ${doc.fileName}.`);
    } catch (error) {
      onNotify(
        error instanceof Error
          ? error.message
          : "Could not delete the document.",
      );
    }
  }

  return (
    <div className="space-y-4">
      {RAW_LOT_DOC_TYPES.map(({ type, label }) => {
        const list = docs.filter((d) => d.docType === type);
        return (
          <div key={type}>
            <div className="flex items-center justify-between gap-2 mb-1">
              <span className="text-xs font-semibold text-slate-800">
                {label}{" "}
                <span className="font-normal text-slate-400">
                  ({list.length})
                </span>
              </span>
              <ChooseFilesButton
                label={`Add ${label} files`}
                disabled={
                  busyType !== null || list.length >= RAW_LOT_DOC_MAX_PER_TYPE
                }
                onPick={(picked) =>
                  void handleUpload(type, picked, list.length)
                }
              />
            </div>
            {busyType === type && (
              <div className="text-[11px] text-slate-500 mb-1">Uploading…</div>
            )}
            {list.length === 0 ? (
              <div className="text-[11px] text-slate-400">No file.</div>
            ) : (
              <ul className="space-y-1">
                {list.map((doc) => (
                  <li
                    key={doc.id}
                    className="flex items-center gap-2 text-[11px] text-slate-700 bg-slate-50 rounded px-2 py-1"
                  >
                    <FileTypeIcon name={doc.fileName} mime={doc.mimeType} />
                    <button
                      type="button"
                      onClick={() => void openDocument(doc, onNotify)}
                      className="truncate flex-1 text-left hover:text-teal-800 hover:underline"
                      title={`Open ${doc.fileName}`}
                    >
                      {doc.fileName}
                    </button>
                    <span className="text-slate-400 tabular-nums">
                      {formatFileSize(doc.sizeBytes)}
                    </span>
                    {doc.uploadedBy && (
                      <span className="hidden sm:inline text-slate-400">
                        · {doc.uploadedBy}
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => void openDocument(doc, onNotify)}
                      className="p-0.5 text-slate-500 hover:text-teal-800"
                      aria-label={`View ${doc.fileName}`}
                    >
                      <Eye className="w-3.5 h-3.5" />
                    </button>
                    {confirmDeleteId === doc.id ? (
                      <span className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => void handleDelete(doc)}
                          className="px-1.5 py-0.5 text-[10px] font-medium text-white bg-red-600 rounded"
                        >
                          Delete
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="px-1 text-[10px] text-slate-500"
                        >
                          Keep
                        </button>
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(doc.id)}
                        className="p-0.5 text-slate-400 hover:text-red-600"
                        aria-label={`Delete ${doc.fileName}`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}
            {(problems[type] ?? []).map((p) => (
              <div key={p} className="mt-1 text-[11px] text-red-700">
                {p}
              </div>
            ))}
          </div>
        );
      })}
      <p className="text-[10px] text-slate-400">
        PDF, PNG or JPEG · up to 10 MB each · up to {RAW_LOT_DOC_MAX_PER_TYPE}{" "}
        files per type
      </p>
    </div>
  );
}

/** Small button for the lot table: shows how many documents a lot has. */
export function LotDocumentsButton({
  lot,
  onOpen,
}: {
  lot: RawMaterialLot;
  onOpen: () => void;
}) {
  const count = lot.documents?.length ?? 0;
  return (
    <button
      type="button"
      onClick={onOpen}
      className={`mt-0.5 inline-flex items-center gap-1 text-[11px] ${
        count
          ? "text-teal-800 hover:text-teal-900"
          : "text-slate-400 hover:text-teal-800"
      }`}
      title="Delivery Order, Invoice, Certificate of Analysis"
    >
      <Paperclip className="w-3 h-3" />
      {count ? `${count} document${count === 1 ? "" : "s"}` : "Add documents"}
    </button>
  );
}
