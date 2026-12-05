// Search is opt-in for each turn. Only the question goes to the fixed public endpoint.
export async function searchReferences(question, signal) {
  const query = question.replace(/\s+/g, " ").trim().slice(0, 160);
  const host = /\p{Script=Han}/u.test(query) ? "zh.wikipedia.org" : "en.wikipedia.org";
  const params = new URLSearchParams({ action: "query", generator: "search", gsrsearch: query,
    gsrnamespace: "0", gsrlimit: "4", prop: "extracts", exintro: "1", explaintext: "1",
    exsentences: "2", format: "json", formatversion: "2" });
  const response = await fetch("https://" + host + "/w/api.php?" + params, {
    signal: AbortSignal.any([signal, AbortSignal.timeout(8000)]), redirect: "error",
    headers: { Accept: "application/json", "User-Agent": "WQS-Workbench/1.0 (opt-in encyclopedia search)" },
  });
  if (!response.ok || !response.body) throw new Error("Search unavailable");
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.length;
    if (size > 256_000) throw new Error("Search response too large");
    chunks.push(chunk);
  }
  const pages = JSON.parse(Buffer.concat(chunks, size).toString("utf8")).query?.pages || [];
  return pages.filter(page => Number.isSafeInteger(page.pageid) && page.pageid > 0 && typeof page.title === "string")
    .sort((a, b) => (a.index || 0) - (b.index || 0)).slice(0, 4).map(page => ({
      title: page.title.slice(0, 140), extract: typeof page.extract === "string" ? page.extract.slice(0, 550) : "",
      url: "https://" + host + "/?curid=" + page.pageid,
    }));
}
