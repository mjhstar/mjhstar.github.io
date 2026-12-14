// 백엔드 기술 노트 — 사이트 공통 스크립트 (외부 파일 없음, defer 로 불러온다 · 설계 14-2)
// 1. 글 목록(#filters 가 있는 페이지 · 프레임 A): 검색 칸 · 왼쪽 주제 · 글 구분(개발 생산성)으로 주제별 묶음을 거르고 주소 질의 문자열(?cat · ?kind · ?q)과 맞춘다
//    글 줄은 HTML 에 이미 다 있다. 여기서 실패해도 모든 묶음이 보인 채로 남는다.
// 2. 글 본문(.post-toc 가 있는 페이지 · 프레임 B): 오른쪽 「이 글에서」 · 글 머리의 접는 차례에 지금 읽는 절을 표시한다
// 3. 경력기술서(.pf-toc · RX095): 왼쪽 목차에 지금 읽는 프로젝트를 표시한다. 좁은 화면에서는 목차를 접은 채 시작한다(UX04)
(function () {
  "use strict";

  // 소문자 · NFC 로 맞춘 뒤 비교한다(설계 14-2)
  function norm(s) {
    s = String(s || "");
    if (s.normalize) s = s.normalize("NFC");
    return s.toLowerCase();
  }

  function words(q) {
    return norm(q).split(/\s+/).filter(Boolean);
  }

  // 좁은 화면 — CSS 의 640px 경계와 같다. 접는 칸(주제 · 경력기술서 목차)은 이 아래에서만 접는다
  var NARROW = "(max-width: 639.98px)";

  function narrowQuery() {
    return window.matchMedia ? window.matchMedia(NARROW) : null;
  }

  function onMediaChange(mq, fn) {
    if (!mq) return;
    if (mq.addEventListener) mq.addEventListener("change", fn);
    else if (mq.addListener) mq.addListener(fn); // 옛 Safari
  }

  // ---- 글 목록 상태 → 글자 · 주소. DOM 을 쓰지 않는 함수라 따로 불러 시험할 수 있다 ----
  // st = { q, cat, kind } · names = { cat: {키: 이름}, kind: {키: 이름} } · counts = {주제 키: 전체 글 수}

  // 상태 줄(UX02): 「분산 시스템 · “Redis” 검색 · 2편」, 조건이 없으면 「전체 41편」
  function listStatusText(st, shown, names) {
    var parts = [];
    if (st.cat !== "all") parts.push(names.cat[st.cat] || st.cat);
    if (st.kind !== "all") parts.push(names.kind[st.kind] || st.kind);
    if (st.q) parts.push("“" + st.q + "” 검색");
    return parts.length ? parts.join(" · ") + " · " + shown + "편" : "전체 " + shown + "편";
  }

  // 접힌 주제 줄(UX01): 「전체 41편」 · 「분산 시스템 5편」 — 주제 옆 숫자와 같은 전체 글 수. 구분을 켜면 뒤에 「· 개발 생산성」
  function topicFoldText(st, names, counts) {
    var t = (names.cat[st.cat] || names.cat.all || "전체") + " " + (counts[st.cat] || 0) + "편";
    if (st.kind !== "all") t += " · " + (names.kind[st.kind] || st.kind);
    return t;
  }

  function hasFilter(st) {
    return Boolean(st.q || st.cat !== "all" || st.kind !== "all");
  }

  // 모르는 값 · 잘못된 값은 오류 없이 「전체」(설계 4절)
  function parseListQuery(search, catValues, kindValues) {
    var p = new URLSearchParams(search);
    var cat = p.get("cat");
    var kind = p.get("kind");
    return {
      q: (p.get("q") || "").trim(),
      cat: catValues.indexOf(cat) >= 0 ? cat : "all",
      kind: kindValues.indexOf(kind) >= 0 ? kind : "all"
    };
  }

  function listQueryString(st) {
    var p = new URLSearchParams();
    if (st.cat !== "all") p.set("cat", st.cat);
    if (st.kind !== "all") p.set("kind", st.kind);
    if (st.q) p.set("q", st.q);
    var qs = p.toString();
    return qs ? "?" + qs : "";
  }

  // 방문 기록에 남기는 법(UX07): 눌러서 고른 것(주제 · 구분 · 지우기 · 초기화)은 push — 뒤로 가기로 앞 조건이 돌아온다.
  // 검색 타이핑 · 첫 진입은 replace — 한 글자마다 기록이 늘지 않는다(설계 5-5). 주소가 같으면 아무것도 하지 않는다.
  // popstate 로 주소가 이미 바뀐 때는 "none".
  function historyAction(mode, nextUrl, currentUrl) {
    if (mode === "none" || nextUrl === currentUrl) return "none";
    return mode === "push" ? "push" : "replace";
  }

  function setupList() {
    var form = document.getElementById("filters");
    var box = document.getElementById("post-groups");
    if (!form || !box) return;

    var qInput = form.querySelector("#q");
    var clearBtn = form.querySelector("[data-clear-q]");
    var statusBox = document.getElementById("list-status");
    var countEl = document.getElementById("count");
    var resetBtn = statusBox ? statusBox.querySelector("[data-reset]") : null;
    var emptyEl = document.getElementById("empty");
    var fold = document.getElementById("topic-fold");
    var foldState = document.getElementById("topic-fold-state");
    // 홈의 「먼저 읽어 볼 글」(UX05) — 조건이 있으면 숨겨 거른 결과와 섞이지 않게 한다
    var featured = document.getElementById("featured");
    var narrow = narrowQuery();
    var topicLinks = Array.prototype.slice.call(document.querySelectorAll(".topic-list a[data-cat]"));
    // 글 구분 거르기 — 누를 때마다 켜고 끈다. 주제 · 검색과 함께 쓴다(RX072)
    var kindLinks = Array.prototype.slice.call(document.querySelectorAll(".kind-filter a[data-kind]"));
    var kindValues = kindLinks.map(function (a) { return a.getAttribute("data-kind"); });
    var catValues = topicLinks.map(function (a) { return a.getAttribute("data-cat"); });
    var names = { cat: {}, kind: {} };
    var counts = {};
    topicLinks.forEach(function (a) {
      var c = a.getAttribute("data-cat");
      names.cat[c] = a.getAttribute("data-label") || c;
      counts[c] = Number(a.getAttribute("data-n")) || 0;
    });
    kindLinks.forEach(function (a) {
      var k = a.getAttribute("data-kind");
      names.kind[k] = a.getAttribute("data-label") || k;
    });
    var groups = Array.prototype.slice.call(box.querySelectorAll(".topic-group")).map(function (sec) {
      return {
        el: sec,
        cat: sec.getAttribute("data-cat") || "",
        rows: Array.prototype.map.call(sec.querySelectorAll(".post-rows > li"), function (li) {
          return { li: li, text: norm(li.getAttribute("data-search") || li.textContent), kind: li.getAttribute("data-kind") || "" };
        })
      };
    });
    var state = { q: "", cat: "all", kind: "all" };
    var timer = null;

    function writeQuery(mode) {
      var loc = window.location;
      var next = loc.pathname + listQueryString(state) + loc.hash;
      var act = historyAction(mode, next, loc.pathname + loc.search + loc.hash);
      if (act === "push") window.history.pushState(null, "", next);
      else if (act === "replace") window.history.replaceState(null, "", next);
    }

    // 바뀔 때만 써서 읽기 프로그램이 같은 문장을 되풀이하지 않게 한다
    function setText(el, text) {
      if (el && el.textContent !== text) el.textContent = text;
    }

    function apply(mode) {
      var ws = words(state.q);
      var shown = 0;
      groups.forEach(function (g) {
        var inCat = state.cat === "all" || g.cat === state.cat;
        var n = 0;
        g.rows.forEach(function (r) {
          var ok = inCat && (state.kind === "all" || r.kind === state.kind) && ws.every(function (w) { return r.text.indexOf(w) >= 0; });
          r.li.hidden = !ok;
          if (ok) n += 1;
        });
        g.el.hidden = n === 0;
        shown += n;
      });
      topicLinks.forEach(function (a) {
        if (a.getAttribute("data-cat") === state.cat) a.setAttribute("aria-current", "true");
        else a.removeAttribute("aria-current");
      });
      kindLinks.forEach(function (a) {
        if (a.getAttribute("data-kind") === state.kind) a.setAttribute("aria-current", "true");
        else a.removeAttribute("aria-current");
      });
      setText(countEl, listStatusText(state, shown, names));
      setText(foldState, topicFoldText(state, names, counts));
      if (resetBtn) resetBtn.hidden = !hasFilter(state); // 조건이 하나라도 있으면(0건일 때만이 아니라)
      if (featured) featured.hidden = hasFilter(state);
      if (clearBtn) clearBtn.hidden = !qInput.value;
      emptyEl.hidden = shown !== 0;
      writeQuery(mode || "replace");
    }

    function showAll() {
      groups.forEach(function (g) {
        g.el.hidden = false;
        g.rows.forEach(function (r) { r.li.hidden = false; });
      });
      emptyEl.hidden = true;
      if (statusBox) statusBox.hidden = true;
      if (fold) fold.open = true;
      if (featured) featured.hidden = false;
    }

    function safeApply(mode) {
      try {
        apply(mode);
      } catch (e) {
        showAll(); // 거르다 실패하면 모두 보여 준다(설계 5-5 「스크립트 없음 · 오류」)
      }
    }

    // 기다리던 검색 타이핑을 지금 상태에 넣는다 — 그 뒤에 누른 주제가 옛 검색어로 기록되지 않게
    function takeQuery() {
      window.clearTimeout(timer);
      state.q = qInput.value.trim();
    }

    // 접는 주제 칸은 좁은 화면에서만 접는다 — 넓은 화면은 CSS 가 접는 줄을 숨기고 여기서 늘 펼친다(UX01)
    function fitFold() {
      if (fold) fold.open = !(narrow && narrow.matches);
    }

    qInput.addEventListener("input", function () {
      if (clearBtn) clearBtn.hidden = !qInput.value;
      window.clearTimeout(timer);
      timer = window.setTimeout(function () {
        state.q = qInput.value.trim();
        safeApply("replace");
      }, 150);
    });
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      takeQuery();
      safeApply("replace");
    });
    // 검색 칸의 「지우기」 — 검색어만 지우고 주제 · 구분은 그대로 둔다
    if (clearBtn) {
      clearBtn.addEventListener("click", function () {
        qInput.value = "";
        takeQuery();
        safeApply("push");
        qInput.focus(); // 누른 단추가 사라져도 초점을 잃지 않게
      });
    }
    // 주제 링크는 스크립트가 없으면 그냥 이동하고, 있으면 쪽을 다시 읽지 않고 거른다
    topicLinks.forEach(function (a) {
      a.addEventListener("click", function (e) {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
        e.preventDefault();
        takeQuery();
        state.cat = a.getAttribute("data-cat");
        safeApply("push");
        // 좁은 화면: 고르면 칸을 접어 바로 아래 목록이 보이게 하고, 초점은 고른 조건이 적힌 접는 줄로 옮긴다
        if (fold && fold.open && narrow && narrow.matches) {
          fold.open = false;
          var summary = fold.querySelector("summary");
          if (summary) summary.focus();
        }
      });
    });
    kindLinks.forEach(function (a) {
      a.addEventListener("click", function (e) {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
        e.preventDefault();
        takeQuery();
        var k = a.getAttribute("data-kind");
        state.kind = state.kind === k ? "all" : k;
        safeApply("push");
      });
    });
    // 상태 줄의 「초기화」 · 빈 상태의 「검색과 주제 모두 풀기」 — 검색어 · 주제 · 구분을 모두 푼다
    document.querySelectorAll("[data-reset]").forEach(function (b) {
      b.addEventListener("click", function () {
        window.clearTimeout(timer);
        qInput.value = "";
        state = { q: "", cat: "all", kind: "all" };
        safeApply("push");
        qInput.focus(); // 누른 단추가 사라져도 초점을 잃지 않게
      });
    });
    // 뒤로 · 앞으로 가기(UX07): 주소에서 조건을 다시 읽어 검색 칸 · 고른 표시 · 목록 · 상태 줄을 함께 되돌린다
    window.addEventListener("popstate", function () {
      window.clearTimeout(timer);
      try {
        state = parseListQuery(window.location.search, catValues, kindValues);
        qInput.value = state.q;
        apply("none");
      } catch (e) {
        showAll();
      }
    });

    try {
      state = parseListQuery(window.location.search, catValues, kindValues);
      qInput.value = state.q;
      apply("replace");
      form.hidden = false;
      // 글자를 먼저 쓰고 보인다 — 숨긴 동안 쓴 글자는 읽기 프로그램이 첫 화면에서 읽지 않는다
      if (statusBox) statusBox.hidden = false;
      fitFold();
      onMediaChange(narrow, fitFold);
    } catch (e) {
      showAll();
    }
  }

  // 오른쪽 차례에서 지금 화면 위쪽에 걸친 절을 표시한다(aria-current="location")
  // 목차(toc) 링크 중 지금 읽는 칸(heads)의 링크에 aria-current 를 붙인다 — 글의 「이 글에서」 · 경력기술서 목차가 함께 쓴다
  // 목차가 자기 안에서 스크롤될 때는 현재 링크가 목차 밖으로 나가면 목차만 움직여 보이게 한다(창은 움직이지 않음)
  function trackCurrent(toc, heads, links) {
    var current = null;
    function reveal(a) {
      if (toc.scrollHeight <= toc.clientHeight + 1) return;
      var t = toc.getBoundingClientRect(), r = a.getBoundingClientRect(), pad = 24;
      if (r.top < t.top + pad) toc.scrollTop -= t.top + pad - r.top;
      else if (r.bottom > t.bottom - pad) toc.scrollTop += r.bottom - (t.bottom - pad);
    }
    function mark(id) {
      if (id === current) return;
      if (current && links[current]) links[current].removeAttribute("aria-current");
      current = id;
      if (id && links[id]) {
        links[id].setAttribute("aria-current", "location");
        reveal(links[id]);
      }
    }
    function update() {
      // 화면 위에서 30% 지점을 지난 마지막 칸. 맨 끝까지 내리면 마지막 칸(짧은 마지막 칸이 30% 선에 닿지 못할 때)
      var line = window.innerHeight * 0.3;
      var id = null;
      heads.forEach(function (h) { if (h.getBoundingClientRect().top <= line) id = h.id; });
      var doc = document.documentElement;
      if (window.innerHeight + window.scrollY >= doc.scrollHeight - 2) id = heads[heads.length - 1].id;
      mark(id);
    }
    var io = new IntersectionObserver(update, { rootMargin: "0px 0px -70% 0px" });
    heads.forEach(function (h) { io.observe(h); });
    // 관찰자는 칸이 경계를 지날 때만 부른다 — 한 번에 멀리 건너뛰면(맨 끝 · 주소의 #) 놓치므로 스크롤마다 한 프레임에 한 번 다시 잰다
    var queued = false;
    window.addEventListener("scroll", function () {
      if (queued) return;
      queued = true;
      window.requestAnimationFrame(function () { queued = false; update(); });
    }, { passive: true });
    update();
  }

  function linkMap(toc) {
    var links = {};
    Array.prototype.forEach.call(toc.querySelectorAll("a[href^='#']"), function (a) {
      links[decodeURIComponent(a.getAttribute("href").slice(1))] = a;
    });
    return links;
  }

  // 글의 차례(UX08): 오른쪽 「이 글에서」 와 글 머리의 접는 차례 모두에 지금 읽는 절을 표시한다.
  // 「목차로 ↑」 를 누르거나 주소 #toc-fold 로 오면(뒤로 · 앞으로 가기 포함) 접는 차례를 펼친다
  function setupPostToc() {
    var fold = document.getElementById("toc-fold");
    var details = fold ? fold.querySelector("details") : null;
    if (details) {
      Array.prototype.forEach.call(document.querySelectorAll('a[href="#toc-fold"]'), function (a) {
        a.addEventListener("click", function () { details.open = true; });
      });
      if (window.location.hash === "#toc-fold") details.open = true;
      // 뒤로 · 앞으로 가기로 #toc-fold 에 다시 와도 펼친다(링크 클릭 · 첫 진입과 같게)
      window.addEventListener("hashchange", function () {
        if (window.location.hash === "#toc-fold") details.open = true;
      });
    }
    if (!("IntersectionObserver" in window)) return;
    var heads = Array.prototype.slice.call(document.querySelectorAll("article h2[id]"));
    [document.querySelector(".post-toc"), fold].forEach(function (toc) {
      if (!toc) return;
      var links = linkMap(toc);
      var hs = heads.filter(function (h) { return links[h.id]; });
      if (hs.length) trackCurrent(toc, hs, links);
    });
  }

  // 경력기술서(RX095): 넓은 화면에서 왼쪽에 고정된 목차에 지금 읽는 프로젝트를 표시한다(좁은 화면에서는 표시만 붙고 꾸밈은 없음)
  function setupPortfolioToc() {
    var toc = document.querySelector(".pf-toc");
    if (!toc || !("IntersectionObserver" in window)) return;
    var links = linkMap(toc);
    var heads = Array.prototype.filter.call(document.querySelectorAll(".pf-project[id]"), function (s) { return links[s.id]; });
    if (!heads.length) return;
    trackCurrent(toc, heads, links);
  }

  // 경력기술서 목차(UX04): 좁은 화면에서는 접힌 채 시작하고, 넓은 화면은 늘 펼친다(접는 줄은 CSS 가 숨김).
  // HTML 은 펼친 채라 스크립트가 없으면 모든 링크가 보인다. 「목차로 ↑」 로 오면 펼친다
  function setupPortfolioFold() {
    var fold = document.querySelector(".pf-toc-fold");
    var narrow = narrowQuery();
    if (!fold || !narrow) return;
    function fit() { fold.open = !narrow.matches; }
    fit();
    onMediaChange(narrow, fit);
    Array.prototype.forEach.call(document.querySelectorAll('a[href="#pf-toc-title"]'), function (a) {
      a.addEventListener("click", function () { fold.open = true; });
    });
    if (window.location.hash === "#pf-toc-title") fold.open = true;
    // 뒤로 · 앞으로 가기로 #pf-toc-title 에 다시 와도 펼친다
    window.addEventListener("hashchange", function () {
      if (window.location.hash === "#pf-toc-title") fold.open = true;
    });
  }

  // 4. preview 로컬 서버(scripts/preview_server.py)에서만: 글 링크 밖의 단추로 공개 · 비공개를 전환하고, 원본이 바뀌면 다시 불러온다(UX13).
  //    정적 호스팅에는 /__preview/ 가 없어 단추를 만들지 않는다(배지는 이름표로만 남는다).
  var PREVIEW_API = (function () {
    var s = document.querySelector('script[src*="assets/site.js"]');
    return s ? s.getAttribute("src").replace(/assets\/site\.js.*$/, "") + "__preview/" : "/__preview/";
  })();

  // 주소 · 경로의 마지막 조각을 NFC 파일 이름으로
  function fileName(path) {
    path = String(path || "").split(/[?#]/)[0];
    try { path = decodeURIComponent(path); } catch (e) { /* 그대로 둔다 */ }
    path = path.substring(path.lastIndexOf("/") + 1);
    return path.normalize ? path.normalize("NFC") : path;
  }

  // 공개 · 비공개 전환 요청 — 서버가 받는 형식 { file, visibility } 그대로. 지금 비공개면 공개로, 공개면 비공개로
  function visibilityRequest(api, file, isPrivate) {
    return {
      url: api + "visibility",
      init: {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ file: file, visibility: isPrivate ? "public" : "private" })
      }
    };
  }

  // 목록 줄 제목(.t)의 글자 — 배지(공개 · 비공개 · 개발 생산성)는 빼고, <wbr> 로 나뉜 글자 조각은 모두 잇는다
  function titleText(el) {
    var out = "";
    Array.prototype.forEach.call(el.childNodes || [], function (n) {
      if (n.nodeType === 3) out += n.nodeValue;
      else if (n.nodeType === 1 && !/(^|\s)(vis-badge|kind-badge)(\s|$)/.test(n.className || "")) out += n.textContent;
    });
    return out.replace(/\s+/g, " ").trim();
  }

  function visButtonLabel(isPrivate) {
    return isPrivate ? "공개로 전환" : "비공개로 전환";
  }

  // 단추를 붙일 자리: 글 목록 줄(li[data-vis-file] — 글 링크 다음, 링크 밖) · 글 머리(.post-meta 의 배지 다음 — 이 쪽 파일)
  function previewTargets() {
    var out = [];
    Array.prototype.forEach.call(document.querySelectorAll("li[data-vis-file]"), function (li) {
      var badge = li.querySelector(".vis-badge");
      var t = li.querySelector(".t");
      if (!badge) return;
      out.push({
        file: fileName(li.getAttribute("data-vis-file")),
        badge: badge,
        title: t ? titleText(t) : "",
        place: function (el) { li.appendChild(el); }
      });
    });
    var head = document.querySelector(".post-meta .vis-badge");
    if (head) {
      out.push({
        file: fileName(window.location.pathname),
        badge: head,
        title: "",
        place: function (el) { head.parentNode.insertBefore(el, head.nextSibling); }
      });
    }
    return out.filter(function (x) { return /\.html$/.test(x.file); });
  }

  // 네이티브 단추라 Enter · Space 는 브라우저가 처리한다. 보내는 동안 다시 누르면 무시하고(중복 전송 막기),
  // 결과 · 실패는 단추 옆 글자(aria-live)로 알린다
  function addVisTool(target) {
    var priv = target.badge.classList.contains("vis-private");
    var wrap = document.createElement("span");
    wrap.className = "vis-tools";
    var btn = document.createElement("button");
    btn.type = "button";
    btn.className = "vis-btn";
    btn.textContent = visButtonLabel(priv);
    if (target.title) btn.setAttribute("aria-label", target.title + " — " + visButtonLabel(priv)); // 목록에서 어느 글인지
    var msg = document.createElement("span");
    msg.className = "vis-msg";
    msg.setAttribute("aria-live", "polite");
    wrap.appendChild(btn);
    wrap.appendChild(msg);
    target.place(wrap);
    var busy = false;
    btn.addEventListener("click", function () {
      if (busy) return;
      busy = true;
      btn.setAttribute("aria-disabled", "true");
      msg.className = "vis-msg";
      msg.textContent = "전환하는 중…";
      var req = visibilityRequest(PREVIEW_API, target.file, priv);
      fetch(req.url, req.init).then(function (r) {
        return r.json().then(function (j) { return { ok: r.ok, j: j }; });
      }).then(function (res) {
        if (!res.ok) throw new Error((res.j && res.j.error) || "알 수 없는 오류");
        msg.textContent = "전환했습니다. 다시 불러옵니다…";
        window.location.reload();
      })["catch"](function (err) {
        busy = false;
        btn.removeAttribute("aria-disabled");
        msg.className = "vis-msg is-error";
        msg.textContent = "전환하지 못했습니다: " + err.message;
      });
    });
  }

  function setupPreview() {
    if (!window.fetch) return;
    fetch(PREVIEW_API + "state", { cache: "no-store" }).then(function (r) {
      if (!r.ok) throw new Error("no preview server");
      return r.json();
    }).then(function (st) {
      if (!st.preview) return;
      previewTargets().forEach(addVisTool);
      // 원본이 바뀌어 다시 만들어지면: 글 목록은 바로 새로고침, 다른 화면은 알림 띄우기
      var version = st.version;
      setInterval(function () {
        fetch(PREVIEW_API + "state", { cache: "no-store" }).then(function (r) { return r.json(); }).then(function (now) {
          if (now.version === version) return;
          version = now.version;
          if (document.getElementById("filters")) { location.reload(); return; }
          if (document.querySelector(".preview-note")) return;
          var n = document.createElement("button");
          n.type = "button";
          n.className = "preview-note";
          n.textContent = "원본이 바뀌어 다시 만들었습니다 — 눌러서 새로고침";
          n.addEventListener("click", function () { location.reload(); });
          document.body.appendChild(n);
        })["catch"](function () { /* 서버가 꺼지면 조용히 멈춘다 */ });
      }, 3000);
    })["catch"](function () { /* preview 서버가 아니면 아무것도 하지 않는다 */ });
  }

  function init() {
    try {
      setupList();
    } catch (e) {
      // 검색 칸은 숨긴 채로 두고 글 줄은 모두 보인다
    }
    try {
      setupPreview();
    } catch (e) {
      // 공개 · 비공개 표시는 이름표로 남는다
    }
    try {
      setupPostToc();
    } catch (e) {
      // 차례 표시만 빠진다
    }
    try {
      setupPortfolioToc();
    } catch (e) {
      // 목차 표시만 빠진다
    }
    try {
      setupPortfolioFold();
    } catch (e) {
      // 목차는 펼친 채로 남는다
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
