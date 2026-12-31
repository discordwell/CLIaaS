"use client";

import { useEffect, useState, useCallback } from "react";

// ---- OpenAPI Types ----

interface PathOperation {
  summary?: string;
  tags?: string[];
  parameters?: Array<{
    name: string;
    in: string;
    required?: boolean;
    schema?: { type?: string; enum?: string[]; format?: string };
  }>;
  requestBody?: {
    required?: boolean;
    content?: Record<string, { schema?: Record<string, unknown> }>;
  };
  responses?: Record<string, { description?: string }>;
}

interface PathItem {
  [method: string]: PathOperation;
}

interface OpenAPISpec {
  info: { title: string; version: string; description: string };
  paths: Record<string, PathItem>;
  tags?: Array<{ name: string; description?: string }>;
}

// ---- CLI and MCP: every line here was typed and worked ----

const cliSections: Array<{ title: string; about: string; lines: Array<[command: string, about: string]> }> = [
  {
    title: "Install",
    about: "Needs Node.js 20 or later and pnpm.",
    lines: [
      ["git clone https://github.com/discordwell/CLIaaS.git && cd CLIaaS && pnpm install", ""],
      ["pnpm build:cli && npm install -g ./packages/cliaas", "gives you the command cliaas in every folder"],
    ],
  },
  {
    title: "Begin",
    about: "Without a database the desk lives in ~/.cliaas/data.",
    lines: [
      ["cliaas demo", "a made-up company with 46 tickets, to try things out"],
      ["cliaas", "the desk: who waits, which drafts wait for you, who works on what"],
      ["cliaas --help", "every command"],
    ],
  },
  {
    title: "Every day",
    about: "--json gives each of these answers as data.",
    lines: [
      ["cliaas inbox", "the tickets that need somebody"],
      ["cliaas next", "take the one that comes first"],
      ["cliaas show 1023", "one ticket with its whole conversation"],
      ['cliaas reply 1024 "It is under Company details."', "without a text your editor opens"],
      ["cliaas approve", "draft after draft, one key each"],
      ['cliaas reject 1028 "The price is wrong"', "the agent reads why"],
      ["cliaas assign 1010 joost", ""],
      ["cliaas tag 1042 billing", ""],
      ["cliaas solve 1027", ""],
      ["cliaas undo 1027", "takes back your last change"],
      ["cliaas find refund", "in every message"],
      ["cliaas watch", "live: who does what"],
    ],
  },
  {
    title: "Claude Code clears the queue",
    about: "It takes ticket after ticket and writes drafts, a person approves them. Nothing goes out before that.",
    lines: [
      ["cliaas init", "in an empty folder: writes .mcp.json, the command /clear-queue, and house rules into CLAUDE.md"],
      ["claude", "allow the server cliaas, then type /clear-queue"],
      ["cliaas approve", "in a second terminal, or approve in the inbox"],
      ["cliaas policy send 0.9", "only if you want it: replies it is 90 % sure of go out by themselves"],
      ["cliaas mcp test", "starts the server and lists its tools"],
    ],
  },
  {
    title: "A desk on a server",
    about: "A key counts as an agent: what it writes waits for approval in the web inbox.",
    lines: [
      ["export CLIAAS_API_URL=https://cliaas.com", ""],
      ["export CLIAAS_API_KEY=cliaas_...", ""],
      ["cliaas", "the same commands, on that desk"],
    ],
  },
];

const methodColors: Record<string, string> = {
  get: "bg-blue-500 text-white",
  post: "bg-emerald-500 text-white",
  patch: "bg-amber-400 text-black",
  put: "bg-orange-500 text-white",
  delete: "bg-red-500 text-white",
};

const HTTP_METHODS = ["get", "post", "put", "patch", "delete"];

export default function DocsPage() {
  const [tab, setTab] = useState<"api" | "cli">("api");
  const [spec, setSpec] = useState<OpenAPISpec | null>(null);
  const [loading, setLoading] = useState(true);
  const [expandedPaths, setExpandedPaths] = useState<Set<string>>(new Set());
  const [filterTag, setFilterTag] = useState("");

  // Auto-switch to CLI tab if #install hash is present
  useEffect(() => {
    if (window.location.hash === "#install") setTab("cli");
  }, []);

  const loadSpec = useCallback(async () => {
    try {
      const res = await fetch("/api/docs");
      const data = await res.json();
      setSpec(data);
    } catch {
      setSpec(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadSpec();
  }, [loadSpec]);

  function togglePath(key: string) {
    setExpandedPaths((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  const filteredPaths = spec
    ? Object.entries(spec.paths).filter(([, pathItem]) => {
        if (!filterTag) return true;
        return Object.values(pathItem).some(
          (op) =>
            typeof op === "object" &&
            op !== null &&
            "tags" in op &&
            Array.isArray((op as PathOperation).tags) &&
            (op as PathOperation).tags!.includes(filterTag)
        );
      })
    : [];

  const tabs = [
    { key: "api" as const, label: "REST API" },
    { key: "cli" as const, label: "CLI and Claude Code" },
  ];

  return (
    <main className="mx-auto min-h-screen w-full max-w-6xl px-6 py-12 text-zinc-950">
      {/* HEADER */}
      <header className="border-2 border-zinc-950 bg-white p-8">
        <div>
          <p className="font-mono text-xs font-bold uppercase tracking-[0.2em] text-zinc-500">
            Documentation
          </p>
          <h1 className="mt-2 text-3xl font-bold">
            {spec?.info.title ?? "CLIaaS"} Documentation
          </h1>
          {spec && (
            <p className="mt-1 text-sm text-zinc-600">
              v{spec.info.version}
            </p>
          )}
        </div>

        {/* Tab Switcher */}
        <div className="mt-6 flex gap-2">
          {tabs.map((t) => (
            <button
              key={t.key}
              onClick={() => setTab(t.key)}
              className={`border-2 px-4 py-2 font-mono text-xs font-bold uppercase transition-colors ${
                tab === t.key
                  ? "border-zinc-950 bg-zinc-950 text-white"
                  : "border-zinc-300 bg-white text-zinc-600 hover:border-zinc-950"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </header>

      {/* API TAB */}
      {tab === "api" && (
        <>
          {/* Tag filters */}
          {spec?.tags && (
            <section className="mt-4 border-2 border-zinc-950 bg-white p-4">
              <p className="font-mono text-xs font-bold uppercase text-zinc-500">
                Filter by tag
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <button
                  onClick={() => setFilterTag("")}
                  className={`border px-3 py-1 font-mono text-xs font-bold uppercase transition-colors ${
                    filterTag === ""
                      ? "border-zinc-950 bg-zinc-950 text-white"
                      : "border-zinc-300 bg-white text-zinc-600 hover:border-zinc-950"
                  }`}
                >
                  All
                </button>
                {spec.tags.map((tag) => (
                  <button
                    key={tag.name}
                    onClick={() => setFilterTag(tag.name)}
                    className={`border px-3 py-1 font-mono text-xs font-bold uppercase transition-colors ${
                      filterTag === tag.name
                        ? "border-zinc-950 bg-zinc-950 text-white"
                        : "border-zinc-300 bg-white text-zinc-600 hover:border-zinc-950"
                    }`}
                  >
                    {tag.name}
                  </button>
                ))}
              </div>
            </section>
          )}

          {loading && (
            <section className="mt-4 border-2 border-zinc-950 bg-white p-8 text-center">
              <p className="font-mono text-sm text-zinc-500">
                Loading API specification...
              </p>
            </section>
          )}

          {spec && !loading && (
            <section className="mt-4 space-y-2">
              {filteredPaths.map(([path, pathItem]) => {
                const methods = Object.entries(pathItem).filter(([m]) =>
                  HTTP_METHODS.includes(m)
                );

                return methods.map(([method, operation]) => {
                  const key = `${method}:${path}`;
                  const isExpanded = expandedPaths.has(key);
                  const op = operation as PathOperation;

                  return (
                    <div key={key} className="border-2 border-zinc-950 bg-white">
                      <button
                        onClick={() => togglePath(key)}
                        className="flex w-full items-center gap-4 px-4 py-3 text-left transition-colors hover:bg-zinc-50"
                      >
                        <span
                          className={`inline-block w-16 px-2 py-0.5 text-center font-mono text-xs font-bold uppercase ${
                            methodColors[method] ?? "bg-zinc-200"
                          }`}
                        >
                          {method}
                        </span>
                        <span className="font-mono text-sm font-bold">{path}</span>
                        <span className="ml-auto text-sm text-zinc-500">
                          {op.summary ?? ""}
                        </span>
                        <span className="font-mono text-xs text-zinc-400">
                          {isExpanded ? "[-]" : "[+]"}
                        </span>
                      </button>

                      {isExpanded && (
                        <div className="border-t border-zinc-200 p-4">
                          {op.summary && (
                            <p className="text-sm text-zinc-700">{op.summary}</p>
                          )}

                          {op.tags && op.tags.length > 0 && (
                            <div className="mt-2 flex gap-2">
                              {op.tags.map((tag) => (
                                <span
                                  key={tag}
                                  className="border border-zinc-300 bg-zinc-100 px-2 py-0.5 font-mono text-xs font-bold"
                                >
                                  {tag}
                                </span>
                              ))}
                            </div>
                          )}

                          {op.parameters && op.parameters.length > 0 && (
                            <div className="mt-4">
                              <h4 className="font-mono text-xs font-bold uppercase text-zinc-500">
                                Parameters
                              </h4>
                              <table className="mt-2 w-full text-sm">
                                <thead>
                                  <tr className="border-b border-zinc-200 bg-zinc-50 text-left">
                                    <th className="px-3 py-2 font-mono text-xs font-bold uppercase text-zinc-500">
                                      Name
                                    </th>
                                    <th className="px-3 py-2 font-mono text-xs font-bold uppercase text-zinc-500">
                                      In
                                    </th>
                                    <th className="px-3 py-2 font-mono text-xs font-bold uppercase text-zinc-500">
                                      Type
                                    </th>
                                    <th className="px-3 py-2 font-mono text-xs font-bold uppercase text-zinc-500">
                                      Required
                                    </th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {op.parameters.map((param) => (
                                    <tr key={param.name} className="border-b border-zinc-100">
                                      <td className="px-3 py-2 font-mono font-bold">{param.name}</td>
                                      <td className="px-3 py-2 text-zinc-600">{param.in}</td>
                                      <td className="px-3 py-2 font-mono text-zinc-600">
                                        {param.schema?.type ?? "string"}
                                        {param.schema?.enum && ` [${param.schema.enum.join(", ")}]`}
                                      </td>
                                      <td className="px-3 py-2">
                                        {param.required ? (
                                          <span className="font-mono text-xs font-bold text-red-500">Yes</span>
                                        ) : (
                                          <span className="font-mono text-xs text-zinc-400">No</span>
                                        )}
                                      </td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          )}

                          {op.requestBody && (
                            <div className="mt-4">
                              <h4 className="font-mono text-xs font-bold uppercase text-zinc-500">
                                Request Body
                                {op.requestBody.required && (
                                  <span className="ml-2 text-red-500">required</span>
                                )}
                              </h4>
                              {op.requestBody.content && (
                                <pre className="mt-2 overflow-x-auto bg-zinc-100 p-3 font-mono text-xs">
                                  {JSON.stringify(
                                    Object.values(op.requestBody.content)[0]?.schema ?? {},
                                    null,
                                    2
                                  )}
                                </pre>
                              )}
                            </div>
                          )}

                          {op.responses && (
                            <div className="mt-4">
                              <h4 className="font-mono text-xs font-bold uppercase text-zinc-500">
                                Responses
                              </h4>
                              <div className="mt-2 space-y-1">
                                {Object.entries(op.responses).map(([code, resp]) => (
                                  <div key={code} className="flex items-center gap-3">
                                    <span
                                      className={`inline-block w-12 text-center font-mono text-xs font-bold ${
                                        code.startsWith("2")
                                          ? "text-emerald-600"
                                          : code.startsWith("4")
                                            ? "text-amber-600"
                                            : "text-red-600"
                                      }`}
                                    >
                                      {code}
                                    </span>
                                    <span className="text-sm text-zinc-600">
                                      {resp.description}
                                    </span>
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                });
              })}
            </section>
          )}

          {spec && !loading && filteredPaths.length === 0 && (
            <section className="mt-4 border-2 border-zinc-950 bg-white p-8 text-center">
              <p className="text-lg font-bold">No endpoints found</p>
              <p className="mt-2 text-sm text-zinc-600">
                Try selecting a different tag filter.
              </p>
            </section>
          )}
        </>
      )}

      {/* CLI TAB */}
      {tab === "cli" && (
        <div id="install" className="mt-4 border-2 border-zinc-950 bg-white">
          {cliSections.map((section) => (
            <section key={section.title} className="border-b border-zinc-200 p-6 last:border-b-0 sm:p-8">
              <h2 className="text-xl font-bold">{section.title}</h2>
              <p className="mt-1 text-sm text-zinc-600">{section.about}</p>
              <dl className="mt-4 space-y-3">
                {section.lines.map(([command, about]) => (
                  <div key={command} className="lg:grid lg:grid-cols-[26rem_1fr] lg:gap-6">
                    <dt className="break-words font-mono text-sm">{command}</dt>
                    <dd className="text-sm text-zinc-600">{about}</dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
        </div>
      )}
    </main>
  );
}
