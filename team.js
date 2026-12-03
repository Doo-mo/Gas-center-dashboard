/* =========================================================================
   가스연료기술센터 — 팀 현황 (센터 실적 대시보드와 별개 페이지)
   실적 엑셀의 국가연구개발사업·수탁용역·시험인증 시트 + '팀인원현황' 시트를 브라우저에서만 읽음
   ========================================================================= */
(function () {
  "use strict";

  const PEOPLE_SHEET = "팀인원현황";
  const GRADE_COLORS = ["#059669", "#2563eb", "#f59e0b", "#ec4899", "#8b5cf6", "#14b8a6", "#64748b"];
  const SHEET_COLORS = { "국가연구개발사업": "#6366f1", "수탁용역": "#ec4899", "시험인증": "#14b8a6" };
  let DATA = null;      // { people: [], projects: {국가..: [], 수탁..: [], 시험..: []} }
  let projTab = "국가연구개발사업";
  const charts = {};

  // ---- 공통 도우미 (센터 대시보드와 같은 규칙) ----
  const norm = s => String(s == null ? "" : s).replace(/\s+/g, "").toLowerCase();
  const clean = s => String(s == null ? "" : s).replace(/\s+/g, " ").trim();
  function toNum(v) {
    if (typeof v === "number") return isFinite(v) ? v : 0;
    const s = String(v == null ? "" : v).replace(/[,\s₩원%]/g, "");
    const n = parseFloat(s);
    return isFinite(n) ? n : 0;
  }
  const fmt = n => (Math.round(n) || 0).toLocaleString("ko-KR") + "원";
  function fmtShort(n) {
    const v = Math.round(n) || 0;
    if (Math.abs(v) >= 1e8) return (v / 1e8).toFixed(1) + "억원";
    if (Math.abs(v) >= 1e4) return Math.round(v / 1e4).toLocaleString("ko-KR") + "만원";
    return v.toLocaleString("ko-KR") + "원";
  }
  const esc = s => String(s).replace(/[&<>"']/g, m => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[m]));
  function normTeam(v) {
    const s = norm(v);
    if (s.includes("전산")) return "전산";
    if (s.includes("탄소")) return "탄소";
    if (s.includes("극저온") || s.includes("저온")) return "극저온";
    return "";
  }
  const isTotalRow = row => row.some(c => /^(총?합계|총계|소계|누계|계)(\(.*\))?$/.test(norm(c)));
  function findHeaderRow(rows, keys) {
    let best = 0, bestScore = 0;
    for (let i = 0; i < Math.min(rows.length, 15); i++) {
      const cells = (rows[i] || []).map(norm);
      const score = keys.filter(k => cells.some(c => c.includes(norm(k)))).length;
      if (score > bestScore) { bestScore = score; best = i; }
    }
    return best;
  }
  function colIndex(row, cands) {
    const cells = (row || []).map(norm);
    for (const c of cands) { const i = cells.indexOf(norm(c)); if (i >= 0) return i; }
    for (const c of cands) { const i = cells.findIndex(x => x && x.includes(norm(c))); if (i >= 0) return i; }
    return -1;
  }
  // 2단 머리글: 윗줄 묶음(예: 당해년도 사업비) 안에서 아랫줄 이름(인건비 등)으로 열 찾기
  function subCol(header, sub, blockKeys, subKey) {
    const H = header.map(norm), S = (sub || []).map(norm);
    let start = H.findIndex(h => blockKeys.some(k => h.includes(norm(k))));
    if (start < 0) start = 0;
    let end = H.findIndex((h, i) => i > start && h);
    if (end < 0) end = H.length;
    for (let i = start; i < Math.max(end, start + 1) + 3 && i < S.length; i++) if (S[i] && S[i].includes(norm(subKey))) return i;
    return -1;
  }
  function mask(name) {
    const s = clean(name);
    if (!document.getElementById("mask").checked || s.length < 2) return s;
    return s.length === 2 ? s[0] + "*" : s[0] + "*".repeat(s.length - 2) + s[s.length - 1];
  }

  // ---- 시트 읽기 ----
  function parsePeople(aoa) {
    const h = findHeaderRow(aoa, ["팀", "이름", "성명", "직급", "기준인건비"]);
    const H = aoa[h] || [];
    const cTeam = colIndex(H, ["팀", "소속"]), cName = colIndex(H, ["이름", "성명"]), cGrade = colIndex(H, ["직급"]),
      cPay = colIndex(H, ["기준인건비"]), cNote = colIndex(H, ["비고"]);
    const out = [];
    for (let r = h + 1; r < aoa.length; r++) {
      const row = aoa[r] || [];
      const name = cName >= 0 ? clean(row[cName]) : "";
      if (!name || isTotalRow(row)) continue;
      out.push({ team: normTeam(row[cTeam]), teamRaw: clean(row[cTeam]), name, grade: clean(row[cGrade]) || "(직급 없음)",
        pay: cPay >= 0 ? toNum(row[cPay]) : 0, note: cNote >= 0 ? clean(row[cNote]) : "" });
    }
    return out;
  }
  function parseNRND(aoa) {
    const h = findHeaderRow(aoa, ["순번", "구분", "팀", "과제명", "주관기관", "역할", "당해년도", "사업비", "진행상태"]);
    const H = aoa[h] || [], S = aoa[h + 1] || [];
    const c = { team: colIndex(H, ["팀"]), title: colIndex(H, ["과제명"]), role: colIndex(H, ["역할"]), state: colIndex(H, ["진행상태"]),
      gubun: colIndex(H, ["구분"]), labor: subCol(H, S, ["당해년도", "사업비"], "인건비"), indirect: subCol(H, S, ["당해년도", "사업비"], "간접비"),
      sum: subCol(H, S, ["당해년도", "사업비"], "합계") };
    const out = [];
    for (let r = h + 2; r < aoa.length; r++) {
      const row = aoa[r] || [];
      const title = clean(row[c.title]);
      if (!title || isTotalRow(row)) continue;
      out.push({ team: normTeam(row[c.team]), title, gubun: clean(row[c.gubun]), role: clean(row[c.role]), state: clean(row[c.state]),
        labor: toNum(row[c.labor]), indirect: toNum(row[c.indirect]), amount: toNum(row[c.sum]) });
    }
    return out;
  }
  function parseService(aoa) {
    const h = findHeaderRow(aoa, ["시험", "용역항목", "시험사료명", "담당", "총입금액", "인정실적", "담당팀"]);
    const H = aoa[h] || [], S = aoa[h + 1] || [];
    const c = { team: colIndex(H, ["담당팀"]), name: colIndex(H, ["시험시료명용역계약명", "용역계약명", "시험사료명"]), person: colIndex(H, ["담당"]),
      company: colIndex(H, ["업체명"]), labor: colIndex(S, ["인건비"]), amount: colIndex(S, ["총인정실적", "인정실적"]) };
    const out = [];
    for (let r = h + 2; r < aoa.length; r++) {
      const row = aoa[r] || [];
      const title = clean(row[c.name]);
      if (!title || isTotalRow(row)) continue;
      out.push({ team: normTeam(row[c.team]), title, company: clean(row[c.company]), person: clean(row[c.person]),
        labor: toNum(row[c.labor]), amount: toNum(row[c.amount]) });
    }
    return out;
  }
  function parseCert(aoa) {
    const h = findHeaderRow(aoa, ["연번", "업체명", "용역기간", "시험", "담당", "총입금실적", "시험수수료", "재료비"]);
    const H = aoa[h] || [];
    const c = { name: colIndex(H, ["시험시료명용역계약명", "용역계약명", "시험/용역항목"]), company: colIndex(H, ["업체명"]),
      person: colIndex(H, ["담당"]), fee: colIndex(H, ["시험수수료"]) };
    const out = [];
    for (let r = h + 1; r < aoa.length; r++) {
      const row = aoa[r] || [];
      const title = clean(row[c.name]);
      if (!title || isTotalRow(row)) continue;
      out.push({ team: "극저온", title, company: clean(row[c.company]), person: clean(row[c.person]), labor: 0, amount: toNum(row[c.fee]) });
    }
    return out;
  }

  function readFile(file) {
    const box = document.getElementById("msgBox");
    box.innerHTML = "";
    const reader = new FileReader();
    reader.onload = e => {
      try {
        const wb = XLSX.read(new Uint8Array(e.target.result), { type: "array" });
        const find = n => wb.SheetNames.find(s => norm(s) === norm(n));
        const aoa = n => XLSX.utils.sheet_to_json(wb.Sheets[find(n)], { header: 1, raw: true, defval: "" });
        const missing = [PEOPLE_SHEET, "국가연구개발사업", "수탁용역", "시험인증"].filter(n => !find(n));
        DATA = {
          people: find(PEOPLE_SHEET) ? parsePeople(aoa(PEOPLE_SHEET)) : [],
          projects: {
            "국가연구개발사업": find("국가연구개발사업") ? parseNRND(aoa("국가연구개발사업")) : [],
            "수탁용역": find("수탁용역") ? parseService(aoa("수탁용역")) : [],
            "시험인증": find("시험인증") ? parseCert(aoa("시험인증")) : []
          }
        };
        if (missing.length) {
          box.innerHTML = '<div class="notice">' + esc("⚠️ 찾지 못한 시트: " + missing.join(", ") +
            (missing.indexOf(PEOPLE_SHEET) >= 0 ? "\n'팀인원현황' 시트가 없으면 인원·기준인건비는 비어 보입니다. 위 ⬇️ 빈 양식으로 시트를 추가해 주세요." : "")) + "</div>";
        }
        document.getElementById("hint").style.display = "none";
        render();
      } catch (err) {
        box.innerHTML = '<div class="err">' + esc("엑셀 파일을 읽는 중 오류가 발생했습니다.\n" + (err && err.message ? err.message : err)) + "</div>";
      }
    };
    reader.readAsArrayBuffer(file);
  }

  // ---- 화면 ----
  // 도넛 가운데 글자 (센터 대시보드와 같은 방식)
  const centerTextPlugin = {
    id: "centerText",
    afterDraw(c) {
      const o = c.options.plugins.centerText, a = c.chartArea;
      if (!o || !o.lines || !a) return;
      const ctx = c.ctx, cx = (a.left + a.right) / 2, cy = (a.top + a.bottom) / 2;
      ctx.save(); ctx.textAlign = "center"; ctx.textBaseline = "middle";
      const lh = o.lineHeight || 24;
      let y = cy - (o.lines.length - 1) * lh / 2;
      o.lines.forEach(l => { ctx.fillStyle = l.color; ctx.font = l.font; ctx.fillText(l.text, cx, y); y += lh; });
      ctx.restore();
    }
  };
  function chart(id, cfg) {
    if (charts[id]) charts[id].destroy();
    charts[id] = new Chart(document.getElementById(id).getContext("2d"), cfg);
  }

  function render() {
    if (!DATA) return;
    const sel = document.getElementById("team"), team = sel.value;
    // 팀을 고르지 않았으면 결과 대신 "팀을 선택해 주세요" 안내 (기본값 전산으로 잘못 넘어가는 것 방지)
    sel.classList.toggle("need", !team);
    document.getElementById("pickTeam").style.display = team ? "none" : "";
    document.getElementById("dash").style.display = team ? "" : "none";
    if (!team) { sel.focus(); return; }
    const people = DATA.people.filter(p => p.team === team);
    const P = {};
    Object.keys(DATA.projects).forEach(s => { P[s] = DATA.projects[s].filter(x => x.team === team); });
    const payTotal = people.reduce((a, p) => a + p.pay, 0);
    const perfBy = {};
    Object.keys(P).forEach(s => { perfBy[s] = P[s].reduce((a, x) => a + x.amount, 0); });
    const perf = Object.values(perfBy).reduce((a, b) => a + b, 0);
    // 기준인건비 대비 팀 전체 실적 (국가과제 + 수탁 + 시험)
    const rate = payTotal > 0 ? (perf / payTotal * 100).toFixed(1) + "%" : "-";

    const grades = {};
    people.forEach(p => { grades[p.grade] = (grades[p.grade] || 0) + 1; });
    const gradeTxt = Object.keys(grades).map(g => esc(g) + " " + grades[g]).join(" · ") || "인원 정보 없음";
    // 윗줄: 인원 · 기준인건비 · 대비 실적 / 아랫줄: 사업 항목별 건수와 실적
    const sheetCard = (s, icon) => kpi(icon + " " + s, P[s].length + "건", "실적 " + fmt(perfBy[s]) +
      (perf > 0 ? " (" + (perfBy[s] / perf * 100).toFixed(1) + "%)" : ""), SHEET_COLORS[s]);
    document.getElementById("kpis").innerHTML =
      kpi("👥 " + team + "팀 인원", people.length + "명", gradeTxt) +
      kpi("💰 기준인건비 합계", fmtShort(payTotal), fmt(payTotal) + (people.length ? "<br>1인 평균 " + fmt(payTotal / people.length) : "")) +
      kpi("📈 기준인건비 대비 실적", rate, "팀 실적 " + fmt(perf) + "<br>÷ 기준인건비 " + fmt(payTotal)) +
      sheetCard("국가연구개발사업", "📁") + sheetCard("수탁용역", "🤝") + sheetCard("시험인증", "🧪");

    // 가운데: "책임 2 / 선임 5 / 연구원 1"처럼 직급별 인원을 모두 한 줄씩 (직급이 많으면 글씨를 작게)
    const short = g => g.replace(/연구원$/, "") || g;
    const gn = Object.keys(grades).length, gSize = gn <= 4 ? 15 : gn <= 6 ? 13 : 11;
    const gradeLines = Object.keys(grades).map(g => ({ text: short(g) + " " + grades[g], font: "700 " + gSize + "px 'Malgun Gothic', sans-serif", color: "#1f2937" }));
    chart("chartGrade", { type: "doughnut", data: { labels: Object.keys(grades), datasets: [{ data: Object.values(grades), backgroundColor: GRADE_COLORS, borderColor: "#fff", borderWidth: 2 }] },
      options: { responsive: true, maintainAspectRatio: false, cutout: "62%", plugins: { legend: { position: "bottom" }, centerText: { lines: gradeLines, lineHeight: gSize + 5 } } },
      plugins: [centerTextPlugin] });
    chart("chartSheet", { type: "doughnut", data: { labels: Object.keys(perfBy), datasets: [{ data: Object.values(perfBy).map(Math.round), backgroundColor: Object.keys(perfBy).map(s => SHEET_COLORS[s]), borderColor: "#fff", borderWidth: 2 }] },
      options: { responsive: true, maintainAspectRatio: false, cutout: "62%",
        plugins: { legend: { position: "bottom" }, tooltip: { callbacks: { label: c => c.label + ": " + fmt(c.parsed) + " (" + (perf > 0 ? (c.parsed / perf * 100).toFixed(1) : "0.0") + "%)" } },
          centerText: { lines: [{ text: team + "팀 실적", font: "12px 'Malgun Gothic', sans-serif", color: "#6b7280" },
                                { text: fmtShort(perf), font: "800 22px 'Malgun Gothic', sans-serif", color: "#065f46" }] } } },
      plugins: [centerTextPlugin] });

    // 인원 표
    let h = "<table><thead><tr><th>이름</th><th>직급</th><th>기준인건비(연)</th><th>비고</th></tr></thead><tbody>";
    h += '<tr class="total"><td class="c">총 ' + people.length + '명</td><td></td><td class="num">' + fmt(payTotal) + "</td><td></td></tr>";
    h += people.map(p => '<tr><td class="c">' + esc(mask(p.name)) + '</td><td class="c">' + esc(p.grade) + '</td><td class="num">' + fmt(p.pay) + "</td><td>" + esc(p.note) + "</td></tr>").join("");
    if (!people.length) h += '<tr><td colspan="4" class="c" style="color:#9ca3af;padding:20px;">' + esc(team) + "팀 인원이 없습니다. '팀인원현황' 시트의 팀 칸을 확인해 주세요.</td></tr>";
    document.getElementById("people").innerHTML = h + "</tbody></table>";

    // 과제 표
    document.getElementById("projTabs").innerHTML = Object.keys(P).map(s =>
      '<button type="button" data-s="' + s + '"' + (s === projTab ? ' class="active"' : "") + ">" + s + " (" + P[s].length + ")</button>").join("");
    const rows = P[projTab];
    const isN = projTab === "국가연구개발사업";
    const cols = isN ? [["title", "과제명"], ["gubun", "구분"], ["role", "역할"], ["state", "진행상태"], ["labor", "인건비", 1], ["indirect", "간접비", 1], ["amount", "당해 사업비 합계", 1]]
      : projTab === "수탁용역" ? [["title", "계약명"], ["company", "업체명"], ["person", "담당"], ["labor", "인건비(A)", 1], ["amount", "총 인정실적", 1]]
      : [["title", "시험/용역"], ["company", "업체명"], ["person", "담당"], ["amount", "시험수수료", 1]];
    let t = "<table><thead><tr>" + cols.map(c => "<th>" + c[1] + "</th>").join("") + "</tr></thead><tbody>";
    t += '<tr class="total">' + cols.map((c, i) => c[2] ? '<td class="num">' + fmt(rows.reduce((a, x) => a + x[c[0]], 0)) + "</td>" : "<td>" + (i === 0 ? "총 " + rows.length + "건" : "") + "</td>").join("") + "</tr>";
    t += rows.map(x => "<tr>" + cols.map(c => c[2] ? '<td class="num">' + fmt(x[c[0]]) + "</td>" :
      '<td' + (c[0] === "title" ? "" : ' class="c"') + ">" + esc(c[0] === "person" ? mask(x.person) : x[c[0]] || "-") + "</td>").join("") + "</tr>").join("");
    if (!rows.length) t += '<tr><td colspan="' + cols.length + '" class="c" style="color:#9ca3af;padding:20px;">해당 과제가 없습니다.</td></tr>';
    document.getElementById("projects").innerHTML = t + "</tbody></table>";
  }
  const kpi = (label, value, sub, color) => '<div class="kpi"' + (color ? ' style="border-top-color:' + color + '"' : "") + '><div class="label">' + label + '</div><div class="value">' + esc(value) + '</div><div class="sub">' + sub + "</div></div>";

  // ---- 이벤트 ----
  document.getElementById("fileInput").addEventListener("change", e => {
    const f = e.target.files[0];
    if (f) { document.getElementById("fileName").textContent = f.name; readFile(f); }
    e.target.value = "";
  });
  // 끌어놓기: 화면 어디에 놓아도 읽음
  const hasFiles = e => e.dataTransfer && Array.from(e.dataTransfer.types || []).includes("Files");
  const drop = document.getElementById("dropZone");
  document.addEventListener("dragover", e => { if (hasFiles(e)) { e.preventDefault(); drop.classList.add("is-dragover"); } });
  document.addEventListener("dragleave", e => { if (!e.relatedTarget) drop.classList.remove("is-dragover"); });
  document.addEventListener("drop", e => {
    if (!hasFiles(e)) return;
    e.preventDefault(); drop.classList.remove("is-dragover");
    const f = e.dataTransfer.files[0];
    if (!f || !/\.(xlsx|xls)$/i.test(f.name)) { document.getElementById("msgBox").innerHTML = '<div class="err">엑셀 파일(.xlsx 또는 .xls)만 올릴 수 있습니다.</div>'; return; }
    document.getElementById("fileName").textContent = f.name; readFile(f);
  });
  document.getElementById("team").addEventListener("change", render);
  document.getElementById("mask").addEventListener("change", render);
  document.getElementById("projTabs").addEventListener("click", e => {
    const b = e.target.closest("button[data-s]");
    if (b) { projTab = b.getAttribute("data-s"); render(); }
  });
  document.getElementById("btnTemplate").addEventListener("click", () => {
    const ws = XLSX.utils.aoa_to_sheet([["팀", "이름", "직급", "기준인건비(연, 원)", "비고"], ["전산", "홍길동", "책임연구원", 90000000, "예시 — 지우고 입력"]]);
    ws["!cols"] = [{ wch: 8 }, { wch: 10 }, { wch: 12 }, { wch: 18 }, { wch: 20 }];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, PEOPLE_SHEET);
    XLSX.writeFile(wb, "팀인원현황_양식.xlsx");
  });
})();
