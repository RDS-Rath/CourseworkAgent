import { useEffect, useRef, useState } from "react";
import {
  ArrowUpRight,
  Boxes,
  CheckCircle2,
  ChevronDown,
  CloudUpload,
  FileArchive,
  FileText,
  LogOut,
  RefreshCw,
  Search,
  X,
} from "lucide-react";
import { connect, type Assignment, type Workspace } from "./api";
import { BriefReview } from "./BriefReview";

const message = (error: unknown) =>
  error instanceof Error ? error.message : "Please try again.";
const size = (n: number) =>
  n < 1048576 ? Math.ceil(n / 1024) + " KB" : (n / 1048576).toFixed(1) + " MB";
const date = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
});

export function Brand({ onHome }: { onHome?: () => void }) {
  return (
    <a className="brand" href="#/" onClick={onHome}>
      <Boxes size={29} strokeWidth={1.8} />
      CourseworkAgent
    </a>
  );
}

function Upload({
  api,
  onChange,
  retry,
  clear,
}: {
  api: Workspace;
  onChange: (item?: Assignment) => void;
  retry?: Assignment;
  clear: () => void;
}) {
  const [file, setFile] = useState<File>();
  const [title, setTitle] = useState(retry?.title ?? "");
  const [module, setModule] = useState(retry?.module ?? "");
  const [university, setUniversity] = useState(retry?.university ?? "");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [drag, setDrag] = useState(false);
  const id = useRef(retry?.id ?? crypto.randomUUID());
  const previous = useRef("");
  function select(files: FileList | null) {
    if (!files?.length || busy) return;
    const next = files[0];
    setFile(undefined);
    if (
      files.length !== 1 ||
      !/\.(pdf|docx|md|txt|html?|zip)$/i.test(next.name) ||
      next.name.length > 255
    )
      return setError(
        "Choose one supported file with a name up to 255 characters.",
      );
    if (!next.size || next.size > 10 * 1024 * 1024)
      return setError("Choose a non-empty file up to 10 MB.");
    if (retry && (next.name !== retry.filename || next.size !== retry.size))
      return setError("Select the original file to resume this upload.");
    setError("");
    setFile(next);
    if (!title)
      setTitle(
        next.name
          .replace(/\.[^.]+$/, "")
          .replace(/[_-]+/g, " ")
          .slice(0, 200),
      );
  }
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!file || busy) return;
    setBusy(true);
    setError("");
    const signature = JSON.stringify([
      title.trim(),
      module.trim(),
      university.trim(),
      file.name,
      file.size,
    ]);
    if (!retry && previous.current && previous.current !== signature) {
      id.current = crypto.randomUUID();
    }
    previous.current = signature;
    try {
      const item = await api.upload(
        {
          id: id.current,
          title: title.trim(),
          module: module.trim(),
          ...(university.trim() ? { university: university.trim() } : {}),
          filename: file.name,
          size: file.size,
        },
        file,
      );
      setFile(undefined);
      setTitle("");
      setModule("");
      setUniversity("");
      id.current = crypto.randomUUID();
      onChange(item);
      clear();
    } catch (err) {
      setError(message(err));
      onChange();
    } finally {
      setBusy(false);
    }
  }
  return (
    <form onSubmit={submit} id="upload">
      <h2>{retry ? "Resume upload" : "New assignment"}</h2>
      {retry && (
        <p>
          Choose {retry.filename} ({size(retry.size)}) again.
        </p>
      )}
      <fieldset disabled={busy}>
        <label>
          Assignment title
          <input
            required
            maxLength={200}
            value={title}
            disabled={!!retry}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Assignment title"
          />
        </label>
        <label>
          Module
          <input
            required
            maxLength={200}
            value={module}
            disabled={!!retry}
            onChange={(e) => setModule(e.target.value)}
            placeholder="Module name or code"
          />
        </label>
        <label>
          University (optional)
          <input
            maxLength={200}
            value={university}
            disabled={!!retry}
            onChange={(e) => setUniversity(e.target.value)}
            placeholder="University name"
          />
        </label>
        <label
          className={"drop " + (drag ? "active" : "")}
          onDragOver={(e) => {
            e.preventDefault();
            setDrag(true);
          }}
          onDragLeave={() => setDrag(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDrag(false);
            select(e.dataTransfer.files);
          }}
        >
          <input
            type="file"
            aria-label="Choose brief"
            accept=".pdf,.docx,.md,.txt,.html,.htm,.zip"
            onChange={(e) => {
              select(e.target.files);
              e.target.value = "";
            }}
          />
          <CloudUpload size={28} />
          <strong>{file ? file.name : "Drop a brief or browse"}</strong>
          <small>
            {file
              ? size(file.size) + " · Choose another file"
              : "PDF, DOCX, TXT, MD, HTML or ZIP · 10 MB max"}
          </small>
        </label>
        {error && <p role="alert">{error}</p>}
        <button
          className="primary"
          disabled={!file || !title.trim() || !module.trim()}
        >
          {busy ? "Uploading…" : api.demo ? "Add to demo" : "Upload brief"}
          <ArrowUpRight size={17} />
        </button>
        {retry && (
          <button type="button" onClick={clear}>
            Cancel
          </button>
        )}
      </fieldset>
      {api.demo && (
        <small>
          Demo saves filenames and details in this browser. File contents stay
          on your device.
        </small>
      )}
    </form>
  );
}

function Dashboard({ api }: { api: Workspace }) {
  const [items, setItems] = useState<Assignment[]>([]);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("all");
  const [open, setOpen] = useState("");
  const [retry, setRetry] = useState<Assignment>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const request = useRef(0);
  async function refresh() {
    const seq = ++request.current;
    setError("");
    setLoading(true);
    try {
      const result = await api.list();
      if (seq === request.current)
        setItems(result.sort((a, b) => b.createdAt.localeCompare(a.createdAt)));
    } catch (err) {
      if (seq === request.current) setError(message(err));
    } finally {
      if (seq === request.current) setLoading(false);
    }
  }
  useEffect(() => {
    void refresh();
  }, []);
  const visible = items.filter(
    (a) =>
      (filter === "all" || a.status === filter) &&
      [a.title, a.module, a.university ?? "", a.filename]
        .join(" ")
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  return (
    <>
      <header>
        <nav>
          <Brand
            onHome={() => {
              setOpen("");
              setRetry(undefined);
              setQuery("");
              setFilter("all");
            }}
          />
          <div className="navgroup">
            <a className="navlink" href="#/results">
              <FileText size={16} />
              Open a review
            </a>
            {api.demo ? (
              <span className="demo">Demo workspace</span>
            ) : (
              <button onClick={api.signOut}>
                <LogOut size={16} />
                Sign out
              </button>
            )}
          </div>
        </nav>
      </header>
      <main>
        <div className="heading">
          <h1>Assignments</h1>
          <button onClick={refresh} disabled={loading}>
            <RefreshCw size={15} />
            {loading ? "Loading…" : "Refresh"}
          </button>
        </div>
        <div className="grid">
          <section>
            <div className="tools">
              <div className="search">
                <Search size={18} />
                <input
                  type="search"
                  aria-label="Search assignments"
                  value={query}
                  placeholder="Search assignments or modules"
                  onChange={(e) => setQuery(e.target.value)}
                />
              </div>
              <select
                aria-label="Filter by status"
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
              >
                <option value="all">All statuses</option>
                <option value="uploaded">Uploaded</option>
                <option value="pending">Pending</option>
              </select>
            </div>
            {error && <p role="alert">{error}</p>}
            <div className="list">
              {visible.map((a) => {
                const Icon = a.filename.toLowerCase().endsWith(".zip")
                  ? FileArchive
                  : FileText;
                return (
                  <article key={a.id}>
                    <button
                      className="row"
                      aria-expanded={open === a.id}
                      onClick={() => setOpen(open === a.id ? "" : a.id)}
                    >
                      <span
                        className={
                          "icon " + a.filename.split(".").pop()?.toLowerCase()
                        }
                      >
                        <Icon size={22} />
                      </span>
                      <span className="name">
                        <strong>{a.title}</strong>
                        <small>
                          {a.module}
                          {a.university ? " · " + a.university : ""}
                        </small>
                      </span>
                      <span className={a.status}>
                        {a.status === "uploaded" ? (
                          <>
                            <CheckCircle2 size={14} />
                            Uploaded
                          </>
                        ) : (
                          "Pending"
                        )}
                      </span>
                      <ChevronDown size={17} />
                    </button>
                    {open === a.id && (
                      <div className="detail">
                        <strong>{a.filename}</strong> · {size(a.size)} ·{" "}
                        {date.format(new Date(a.createdAt))}
                        {a.status === "pending" ? (
                          <button
                            onClick={() => {
                              setRetry(a);
                              document
                                .getElementById("upload")
                                ?.scrollIntoView({ block: "nearest" });
                            }}
                          >
                            Resume upload
                          </button>
                        ) : (
                          <BriefReview api={api} item={a} />
                        )}
                      </div>
                    )}
                  </article>
                );
              })}
              {!visible.length && !error && (
                <div className="empty">
                  {loading ? (
                    "Loading assignments…"
                  ) : items.length ? (
                    <button
                      onClick={() => {
                        setQuery("");
                        setFilter("all");
                      }}
                    >
                      <X size={16} />
                      Clear filters
                    </button>
                  ) : (
                    "Add your first assignment to get started."
                  )}
                </div>
              )}
            </div>
          </section>
          <Upload
            key={retry?.id ?? "new"}
            api={api}
            retry={retry}
            clear={() => setRetry(undefined)}
            onChange={(item) => {
              if (!item) {
                void refresh();
                return;
              }
              request.current++;
              setLoading(false);
              setError("");
              setQuery("");
              setFilter("all");
              setItems((old) => [item, ...old.filter((a) => a.id !== item.id)]);
              setOpen(item.id);
            }}
          />
        </div>
      </main>
    </>
  );
}

type CloudState =
  | { phase: "loading" }
  | { phase: "login"; login: () => Promise<void> }
  | { phase: "ready"; api: Workspace }
  | { phase: "error"; message: string };

export function Cloud() {
  const [state, setState] = useState<CloudState>({ phase: "loading" });
  useEffect(() => {
    let live = true;
    connect()
      .then((api) => {
        if (!live) return;
        if ("login" in api) setState({ phase: "login", login: api.login });
        else setState({ phase: "ready", api });
      })
      .catch((err) => {
        if (live) setState({ phase: "error", message: message(err) });
      });
    return () => {
      live = false;
    };
  }, []);
  if (state.phase === "ready") return <Dashboard api={state.api} />;
  if (state.phase === "loading")
    return (
      <main className="welcome">
        <Brand />
        <p aria-live="polite">Loading workspace…</p>
      </main>
    );
  return (
    <main className="welcome">
      <Brand />
      {state.phase === "error" ? (
        <>
          <p role="alert">{state.message}</p>
          <button onClick={() => location.reload()}>Try again</button>
        </>
      ) : (
        <>
          <h1>Assignment workspace</h1>
          <button
            className="primary"
            onClick={() =>
              state.phase === "login" &&
              state.login().catch((err) =>
                setState({ phase: "error", message: message(err) }),
              )
            }
          >
            Sign in
            <ArrowUpRight size={18} />
          </button>
        </>
      )}
    </main>
  );
}
