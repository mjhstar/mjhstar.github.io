// 글 안의 h2 로 오른쪽 목차를 만들고, 접는 블록(결정 기록 · 트러블슈팅 사례 · 배운 점)에 모두 펼치기 버튼을 단다
document.addEventListener("DOMContentLoaded", () => {
  const toc = document.querySelector(".toc ol");
  if (toc) {
    document.querySelectorAll("article h2").forEach((h, i) => {
      if (!h.id) h.id = "s" + (i + 1);
      const li = document.createElement("li");
      const a = document.createElement("a");
      a.href = "#" + h.id;
      a.textContent = h.textContent;
      li.appendChild(a);
      toc.appendChild(li);
    });
  }

  // h2 아래에 접는 블록이 둘 이상이면 「모두 펼치기 / 모두 접기」 버튼을 단다
  document.querySelectorAll("article h2").forEach((h) => {
    const group = [];
    for (let el = h.nextElementSibling; el && el.tagName !== "H2"; el = el.nextElementSibling) {
      if (el.matches("details.record, details.qa")) group.push(el);
      el.querySelectorAll(":scope details").forEach((d) => group.push(d));
    }
    if (group.length < 2) return;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "fold-all";
    const sync = () => { btn.textContent = group.every((d) => d.open) ? "모두 접기" : "모두 펼치기"; };
    btn.addEventListener("click", () => {
      const open = !group.every((d) => d.open);
      group.forEach((d) => { d.open = open; });
      sync();
    });
    group.forEach((d) => d.addEventListener("toggle", sync));
    sync();
    h.insertAdjacentElement("afterend", btn);
  });

  // 주소의 # 이 접힌 블록 안을 가리키면 펼친다
  const openTarget = () => {
    const id = decodeURIComponent(location.hash.slice(1));
    const el = id && document.getElementById(id);
    for (let p = el; p; p = p.parentElement) if (p.tagName === "DETAILS") p.open = true;
  };
  window.addEventListener("hashchange", openTarget);
  openTarget();

  // 인쇄할 때는 모두 펼친다
  window.addEventListener("beforeprint", () => document.querySelectorAll("details").forEach((d) => { d.open = true; }));

  if (window.hljs) {
    document.querySelectorAll("pre code").forEach((el) => window.hljs.highlightElement(el));
  }
});
