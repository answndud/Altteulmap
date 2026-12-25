// smoke-remote가 호출하는 응답만 흉내 내는 fetch 대체. 네트워크를 쓰지 않는다.
let revoked = false;
const origin = "https://smoke.test";
const flags = "Path=/; HttpOnly; SameSite=Lax; Secure";

function reply(body, status = 200, headers = []) {
  const text = typeof body === "string" ? body : JSON.stringify(body);
  return new Response(text, { status, headers });
}

globalThis.fetch = async (input, options = {}) => {
  const url = new URL(input);
  const path = url.pathname;
  const cookie = new Headers(options.headers).get("cookie") ?? "";
  const session = cookie.includes("altteulmap.session=live") && !revoked;
  const database = { source: "database", items: [{ id: "p1" }] };

  if (path === "/api/health") {
    const checks = ["runtime", "public-config", "auth-providers", "database", "static-assets"]
      .map((name) => ({ name, status: "ok", source: "hyperdrive" }));
    return reply({ status: "ok", ok: true, deep: true, checks });
  }
  if (path === "/robots.txt") return reply(`Sitemap: ${origin}/sitemap.xml`);
  if (path === "/sitemap.xml") return reply(`<urlset><loc>${origin}/</loc><loc>${origin}/place/p1</loc></urlset>`);
  if (path === "/api/config/public") return reply({ naverMapKeyId: "k" });
  if (path === "/api/places/map" || path === "/api/places/p1") return reply(database);
  if (path === "/api/places/p1/comments") return reply({ ok: false }, 400);
  if (path === "/api/admin/places") return session ? reply(database) : reply({}, 401);
  if (path === "/api/auth/providers") return reply({ kakao: {}, naver: {} });
  if (path.startsWith("/api/auth/signin/")) {
    const provider = path.split("/").at(-1);
    const host = provider === "kakao" ? "kauth.kakao.com" : "nid.naver.com";
    const redirect = encodeURIComponent(`${origin}/api/auth/callback/${provider}`);
    return reply("", 302, [
      ["location", `https://${host}/authorize?state=s&redirect_uri=${redirect}`],
      ["set-cookie", `altteulmap.oauth-state=s; ${flags}`],
    ]);
  }
  if (path === "/api/auth/csrf") return reply({ csrfToken: "t" });
  if (path === "/api/auth/callback/credentials") {
    return reply({ url: "/admin" }, 200, [["set-cookie", `altteulmap.session=live; ${flags}`]]);
  }
  if (path.startsWith("/api/auth/callback/")) return reply("", 302, [["location", "/login?error=OAuthCallback"]]);
  if (path === "/api/auth/session") {
    return reply(session ? { user: { email: "admin@example.com", role: "admin" }, expires: "2030-01-01" } : {});
  }
  if (path === "/api/auth/signout") {
    revoked = process.env.FAKE_REVOKES_SESSION === "1";
    return reply({ url: "/bookmarks" }, 200, [["set-cookie", `altteulmap.session=; Max-Age=0; ${flags}`]]);
  }
  return reply('알뜰맵<div id="root"></div>');
};
