/* =========================================================================
   가스연료기술센터 — 팀 현황 (센터 실적 대시보드와 별개 페이지)
   실적 엑셀의 국가연구개발사업·수탁용역·시험인증 시트 + '팀인원현황' 시트를 브라우저에서만 읽음
   ========================================================================= */
(function () {
  "use strict";

  const PEOPLE_SHEET = "팀인원현황";
  const TEAM_NAMES = { "전산": "전산엔지니어링연구팀", "탄소": "탄소중립기술연구팀", "극저온": "극저온시스템연구팀" };
  // 분야 색: 액화수소 파랑, 액화CO2 초록, 미분류 회색, 나머지는 차례대로
  const FIELD_COLORS = { "액화수소": "#2563eb", "액화CO2": "#059669", "미분류": "#9ca3af" };
  const FIELD_OTHER = ["#f59e0b", "#ec4899", "#8b5cf6", "#14b8a6", "#64748b"];
  const fieldColors = names => { let k = 0; return names.map(n => FIELD_COLORS[String(n).replace(/\s/g, "").replace("₂", "2").toUpperCase()] || FIELD_OTHER[k++ % FIELD_OTHER.length]); };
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
  // 엑셀 '비고' 등에 "건수제외"라고 적은 행은 건수에서만 빼고 금액은 그대로 (예: 같은 시험을 여러 번 나눠 입금한 행)
  const noCountRow = row => row.some(v => /건수\s*제외/.test(String(v == null ? "" : v)));
  // 건수 = 건수제외 표시 행을 뺀 뒤, 같은 key(국가연구개발사업은 과제명)는 1건으로
  const countOf = rows => new Set(rows.filter(x => !x.noCount).map(x => x.key)).size;

  function parseNRND(aoa) {
    const h = findHeaderRow(aoa, ["순번", "구분", "팀", "과제명", "주관기관", "역할", "당해년도", "사업비", "진행상태"]);
    const H = aoa[h] || [], S = aoa[h + 1] || [];
    const c = { team: colIndex(H, ["팀"]), title: colIndex(H, ["과제명"]), role: colIndex(H, ["역할"]), state: colIndex(H, ["진행상태"]),
      gubun: colIndex(H, ["구분"]), field: colIndex(H, ["분야구분", "분야"]), labor: subCol(H, S, ["당해년도", "사업비"], "인건비"), indirect: subCol(H, S, ["당해년도", "사업비"], "간접비"),
      sum: subCol(H, S, ["당해년도", "사업비"], "합계") };
    const out = [];
    for (let r = h + 2; r < aoa.length; r++) {
      const row = aoa[r] || [];
      const title = clean(row[c.title]);
      if (!title || isTotalRow(row)) continue;
      // 건수: 과제명이 같은 행(연차가 연내 종료돼 두 줄인 과제 등)은 1건 — 금액은 행마다 그대로 합산
      out.push({ key: "T:" + title.replace(/\s/g, ""), noCount: noCountRow(row), team: normTeam(row[c.team]), title, gubun: clean(row[c.gubun]), field: c.field >= 0 ? clean(row[c.field]) : "", role: clean(row[c.role]), state: clean(row[c.state]),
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
      out.push({ key: "R:" + r, noCount: noCountRow(row), team: normTeam(row[c.team]), title, company: clean(row[c.company]), person: clean(row[c.person]),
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
      out.push({ key: "R:" + r, noCount: noCountRow(row), team: "극저온", title, company: clean(row[c.company]), person: clean(row[c.person]), labor: 0, amount: toNum(row[c.fee]) });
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
  // 도넛 바깥 이름표: 각 조각에서 선을 빼서 "항목 / 건수, 금액"을 항상 표시 (마우스 안 올려도 보임)
  const outLabelPlugin = {
    id: "outLabels",
    afterDatasetsDraw(c) {
      const o = c.options.plugins.outLabels;
      if (!o || !o.texts || c.$narrow) return;  // 아주 좁은 화면은 선 이름표 대신 범례에 건수·금액 표시
      const ctx = c.ctx, data = c.data.datasets[0].data, items = [];
      c.getDatasetMeta(0).data.forEach((arc, i) => {
        if (!data[i]) return;
        const { x, y, startAngle, endAngle, outerRadius } = arc.getProps(["x", "y", "startAngle", "endAngle", "outerRadius"], true);
        const a = (startAngle + endAngle) / 2, right = Math.cos(a) >= 0;
        items.push({ i, right, a, x0: x + Math.cos(a) * outerRadius, y0: y + Math.sin(a) * outerRadius,
          y1: y + Math.sin(a) * (outerRadius + 12), cx: x, cy: y, r: outerRadius });
      });
      // 같은 쪽 이름표끼리 겹치지 않게 벌림: 위쪽 절반은 위로, 아래쪽 절반은 아래로 (도넛 위·아래 여백까지 사용)
      const top = c.chartArea.top - 34, bottom = c.chartArea.bottom + 6, gap = 44;  // 글자가 캔버스 위·범례에 닿지 않는 범위
      [true, false].forEach(side => {
        const up = items.filter(t => t.right === side && t.y1 < t.cy).sort((p, q) => q.y1 - p.y1);
        const dn = items.filter(t => t.right === side && t.y1 >= t.cy).sort((p, q) => p.y1 - q.y1);
        up.forEach((t, k) => { t.ly = k ? Math.min(t.y1, up[k - 1].ly - gap) : t.y1; });
        dn.forEach((t, k) => { t.ly = k ? Math.max(t.y1, dn[k - 1].ly + gap) : (up.length ? Math.max(t.y1, up[0].ly + gap) : t.y1); });
        // 위·아래 끝을 넘으면 안쪽으로 밀어 넣음
        const all = up.slice().reverse().concat(dn);
        all.forEach((t, k) => { t.ly = Math.max(t.ly, top + k * gap); });
        all.forEach((t, k) => { t.ly = Math.min(t.ly, bottom - (all.length - 1 - k) * gap); });
      });
      ctx.save();
      const labelW = measureLabels(ctx, o.texts);
      items.forEach(t => {
        // 선: 조각 끝에서 대각선 하나 → 가로선 하나. 대각선이 도넛 안으로 들어가지 않도록 꺾는 점을 바깥쪽으로 잡음
        // (원 위의 점에서 바깥쪽을 향해 나가는 직선은 원 안으로 들어가지 않음: (꺾는점 - 시작점)·(시작점 - 중심) ≥ 0)
        const s = t.right ? 1 : -1, nx = t.x0 - t.cx, ny = t.y0 - t.cy;
        let bx = t.x0 + s * 8;
        if (Math.abs(nx) > 1) { const need = t.x0 - (t.ly - t.y0) * ny / nx; if ((need - bx) * s > 0) bx = need + s * 2; }
        // 글자가 캔버스 밖으로 나가지 않을 만큼까지만 바깥으로
        const maxOut = (s > 0 ? c.width - t.cx : t.cx) - labelW - 18;
        bx = t.cx + s * Math.min(Math.abs(bx - t.cx), maxOut - 10);
        const ex = t.cx + s * Math.min(Math.max(Math.abs(bx - t.cx) + 10, t.r + 18), maxOut);
        ctx.strokeStyle = "#9ca3af"; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(t.x0, t.y0); ctx.lineTo(bx, t.ly); ctx.lineTo(ex, t.ly); ctx.stroke();
        ctx.textAlign = t.right ? "left" : "right"; ctx.textBaseline = "middle";
        const tx = ex + (t.right ? 4 : -4);
        ctx.fillStyle = c.data.datasets[0].backgroundColor[t.i];
        ctx.font = "700 13px 'Malgun Gothic', sans-serif"; ctx.fillText(o.texts[t.i][0], tx, t.ly - 9);
        ctx.fillStyle = "#1f2937";
        ctx.font = "13px 'Malgun Gothic', sans-serif"; ctx.fillText(o.texts[t.i][1], tx, t.ly + 9);
      });
      ctx.restore();
    }
  };

  // 이름표 자리: 좌우 여백(padding)을 주면 범례까지 좁아져 여러 줄이 되므로, 대신 도넛 크기를 화면 폭에 맞춰 줄임
  // 이름표 글자 폭 (두 줄 중 넓은 쪽)
  function measureLabels(ctx, texts) {
    ctx.save();
    const w = Math.max(0, ...texts.map(t => { ctx.font = "700 13px 'Malgun Gothic', sans-serif"; const w1 = ctx.measureText(t[0]).width;
      ctx.font = "13px 'Malgun Gothic', sans-serif"; return Math.max(w1, ctx.measureText(t[1]).width); }));
    ctx.restore();
    return w;
  }
  // 도넛 크기: 좌우에 이름표 글자 폭 + 선 자리를 남김. 폰처럼 좁은 화면(차트 폭 480px 미만)은 그 자리가 안 나오므로
  // 선 이름표를 끄고(c.$narrow) 범례를 세로 목록으로 바꿔 건수·금액을 붙여 보여줌
  const fitRadiusPlugin = {
    id: "fitRadius",
    beforeUpdate(c) {
      const o = c.options.plugins.outLabels, hr = (c.height - 125) / 2;
      c.$narrow = c.width < 480;
      const r = c.$narrow || !o || !o.texts ? Math.min(c.width / 2 - 10, hr) : Math.max(50, Math.min(c.width / 2 - measureLabels(c.ctx, o.texts) - 30, hr));
      c.data.datasets.forEach(d => { d.radius = r; });
    }
  };

  // 범례: 그래프와 조금 띄우고(padding), 색 상자를 작게 해서 한 줄로
  // (Chart.js는 범례 항목을 '제목 높이' 아래부터 그리므로, 빈 제목의 여백으로 그래프와의 간격을 만듦)
  const LEGEND = { position: "bottom", title: { display: true, text: "", font: { size: 1 }, padding: { top: 16, bottom: 0 } },
                   labels: { boxWidth: 13, boxHeight: 13, padding: 10, font: { size: 13 },
                     generateLabels: c => {
                       const items = Chart.overrides.doughnut.plugins.legend.labels.generateLabels(c), o = c.options.plugins.outLabels;
                       return c.$narrow && o && o.texts ? items.map(it => Object.assign(it, { text: it.text + " " + o.texts[it.index][1] })) : items;
                     } } };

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
      // 도넛 안쪽 구멍보다 글자가 넓으면 글자 크기를 줄임 (좁은 폰 화면)
      const arc = c.getDatasetMeta(0).data[0], room = arc ? arc.innerRadius * 2 * 0.86 : 1e9;
      o.lines.forEach(l => {
        ctx.font = l.font;
        const w = ctx.measureText(l.text).width;
        if (w > room) ctx.font = l.font.replace(/(\d+)px/, (m, n) => Math.floor(n * room / w) + "px");
        ctx.fillStyle = l.color; ctx.fillText(l.text, cx, y); y += lh;
      });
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
    document.getElementById("btnCapture").style.display = team ? "" : "none";
    if (!team) { sel.focus(); return; }
    const people = DATA.people.filter(p => p.team === team);
    const P = {};
    Object.keys(DATA.projects).forEach(s => { P[s] = DATA.projects[s].filter(x => x.team === team); });
    const payTotal = people.reduce((a, p) => a + p.pay, 0);
    const perfBy = {};
    Object.keys(P).forEach(s => { perfBy[s] = P[s].reduce((a, x) => a + x.amount, 0); });
    const perf = Object.values(perfBy).reduce((a, b) => a + b, 0);
    const teamName = TEAM_NAMES[team] || team;

    const grades = {};
    people.forEach(p => { (grades[p.grade] = grades[p.grade] || []).push(p.name); });
    // 직급마다 한 줄: "책임연구원 3 (이름, 이름, …)" — 이름은 엑셀 '팀인원현황' 시트 순서대로
    const gradeTxt = Object.keys(grades).map(g => esc(g) + " " + grades[g].length + " (" + grades[g].map(esc).join(", ") + ")").join("<br>") || "인원 정보 없음";
    // 윗줄: 인원 · ERP 기준인건비 · 팀 실적 / 아랫줄: 사업 항목별 건수와 실적(둘 다 크게)
    const sheetCard = (s, icon, note) => kpi(icon + " " + s + note, countOf(P[s]) + "건 · " + fmt(perfBy[s]), "", SHEET_COLORS[s]);
    document.getElementById("kpis").innerHTML =
      kpi("👥 " + teamName + " 인원", people.length + "명", gradeTxt) +
      kpi("💰 ERP 기준 팀 기준인건비 합계", fmtShort(payTotal), fmt(payTotal) + (people.length ? " · 1인 평균 " + fmt(payTotal / people.length) : "")) +
      kpi("📈 " + teamName + " 실적현황", fmtShort(perf), fmt(perf) + " (국가연구개발사업 + 수탁용역 + 시험인증)") +
      sheetCard("국가연구개발사업", "📁", "(인·간접비)") + sheetCard("수탁용역", "🤝", "(인·간접비)") + sheetCard("시험인증", "🧪", "(재료비 제외)");

    // 분야별 과제 (국가연구개발사업의 '분야구분' 열 기준). 가운데에 총 분야 수
    const fields = {}, fieldAmt = {};
    const fieldRows = {};
    P["국가연구개발사업"].forEach(x => { const f = x.field || "미분류"; (fieldRows[f] = fieldRows[f] || []).push(x); fieldAmt[f] = (fieldAmt[f] || 0) + x.amount; });
    Object.keys(fieldRows).forEach(f => { fields[f] = countOf(fieldRows[f]); });
    const nField = Object.keys(fields).filter(f => f !== "미분류").length;
    chart("chartField", { type: "doughnut", data: { labels: Object.keys(fields), datasets: [{ data: Object.values(fields), backgroundColor: fieldColors(Object.keys(fields)), borderColor: "#fff", borderWidth: 2 }] },
      options: { responsive: true, maintainAspectRatio: false, cutout: "62%",
        layout: { padding: { top: 50, bottom: 22 } },
        plugins: { legend: LEGEND, tooltip: { callbacks: { label: c => c.label + ": " + c.parsed + "건 · " + fmt(fieldAmt[c.label]) } },
          outLabels: { texts: Object.keys(fields).map(f => [f, fields[f] + "건, " + fmtShort(fieldAmt[f])]) },
          centerText: { lines: [{ text: "총 분야", font: "13px 'Malgun Gothic', sans-serif", color: "#6b7280" },
                                { text: nField + "개", font: "800 24px 'Malgun Gothic', sans-serif", color: "#065f46" }] } } },
      plugins: [centerTextPlugin, outLabelPlugin, fitRadiusPlugin] });
    document.getElementById("sheetTitle").textContent = "사업 항목별 " + teamName + " 실적";
    chart("chartSheet", { type: "doughnut", data: { labels: Object.keys(perfBy), datasets: [{ data: Object.values(perfBy).map(Math.round), backgroundColor: Object.keys(perfBy).map(s => SHEET_COLORS[s]), borderColor: "#fff", borderWidth: 2 }] },
      options: { responsive: true, maintainAspectRatio: false, cutout: "62%",
        layout: { padding: { top: 50, bottom: 22 } },
        plugins: { legend: LEGEND, tooltip: { callbacks: { label: c => c.label + ": " + fmt(c.parsed) + " (" + (perf > 0 ? (c.parsed / perf * 100).toFixed(1) : "0.0") + "%)" } },
          outLabels: { texts: Object.keys(perfBy).map(s => [s, countOf(P[s]) + "건, " + fmtShort(perfBy[s])]) },
          centerText: { lines: [{ text: "팀 실적", font: "13px 'Malgun Gothic', sans-serif", color: "#6b7280" },
                                { text: fmtShort(perf), font: "800 24px 'Malgun Gothic', sans-serif", color: "#065f46" }] } } },
      plugins: [centerTextPlugin, outLabelPlugin, fitRadiusPlugin] });

    lastP = P;
    renderProjects();
  }

  // 실적 현황 표 (센터 대시보드처럼 크게) — 탭을 바꿀 때는 이 표만 다시 그림 (차트는 그대로)
  let lastP = null;
  function renderProjects() {
    const P = lastP;
    if (!P) return;
    document.getElementById("projTabs").innerHTML = Object.keys(P).map(s =>
      '<button type="button" data-s="' + s + '"' + (s === projTab ? ' class="active"' : "") + ">" + s + " (" + countOf(P[s]) + ")</button>").join("");
    const rows = P[projTab];
    const isN = projTab === "국가연구개발사업";
    const cols = isN ? [["title", "과제명"], ["gubun", "구분"], ["role", "역할"], ["state", "진행상태"], ["labor", "인건비", 1], ["indirect", "간접비", 1], ["amount", "당해 사업비 합계", 1]]
      : projTab === "수탁용역" ? [["title", "계약명"], ["company", "업체명"], ["person", "담당"], ["labor", "인건비(A)", 1], ["amount", "총 인정실적", 1]]
      : [["title", "시험/용역"], ["company", "업체명"], ["person", "담당"], ["amount", "시험수수료", 1]];
    let t = "<table><thead><tr>" + cols.map(c => "<th>" + c[1] + "</th>").join("") + "</tr></thead><tbody>";
    t += '<tr class="total">' + cols.map((c, i) => c[2] ? '<td class="num">' + fmt(rows.reduce((a, x) => a + x[c[0]], 0)) + "</td>" : "<td>" + (i === 0 ? "총 " + countOf(rows) + "건" + (countOf(rows) !== rows.length ? " (" + rows.length + "행)" : "") : "") + "</td>").join("") + "</tr>";
    t += rows.map(x => "<tr>" + cols.map(c => c[2] ? '<td class="num">' + fmt(x[c[0]]) + "</td>" :
      '<td' + (c[0] === "title" ? "" : ' class="c"') + ">" + esc(x[c[0]] || "-") + "</td>").join("") + "</tr>").join("");
    if (!rows.length) t += '<tr><td colspan="' + cols.length + '" class="c" style="color:#9ca3af;padding:20px;">해당 과제가 없습니다.</td></tr>';
    document.getElementById("projects").innerHTML = t + "</tbody></table>";
  }
  const kpi = (label, value, sub, color) => '<div class="kpi"' + (color ? ' style="border-top-color:' + color + '"' : "") + '><div class="label">' + label + '</div><div class="value">' + esc(value) + "</div>" + (sub ? '<div class="sub">' + sub + "</div>" : "") + "</div>";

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
  document.getElementById("projTabs").addEventListener("click", e => {
    const b = e.target.closest("button[data-s]");
    if (b) { projTab = b.getAttribute("data-s"); renderProjects(); }
  });
  // 화면 캡처: 센터 대시보드와 같은 방식 — 카드 + 그래프만 PNG로 저장 (아래 표 제외)
  document.getElementById("btnCapture").addEventListener("click", () => {
    const b = document.getElementById("btnCapture"), d = new Date(), p = n => String(n).padStart(2, "0");
    const team = document.getElementById("team").value;
    b.disabled = true;
    html2canvas(document.getElementById("captureArea"), { scale: 2, backgroundColor: "#f4f6fa", useCORS: true }).then(canvas => {
      const a = document.createElement("a");
      a.download = (TEAM_NAMES[team] || team) + "_팀현황_" + d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + ".png";
      a.href = canvas.toDataURL("image/png");
      a.click();
    }).catch(err => {
      document.getElementById("msgBox").innerHTML = '<div class="err">' + esc("화면 캡처 중 오류가 발생했습니다.\n" + (err && err.message ? err.message : err)) + "</div>";
    }).finally(() => { b.disabled = false; });
  });
  document.getElementById("btnTemplate").addEventListener("click", () => {
    const ws = XLSX.utils.aoa_to_sheet([["팀", "이름", "직급", "기준인건비(연, 원)", "비고"], ["전산", "홍길동", "책임연구원", 90000000, "예시 — 지우고 입력"]]);
    ws["!cols"] = [{ wch: 8 }, { wch: 10 }, { wch: 12 }, { wch: 18 }, { wch: 20 }];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, PEOPLE_SHEET);
    XLSX.writeFile(wb, "팀인원현황_양식.xlsx");
  });
})();
