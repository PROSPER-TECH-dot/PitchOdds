const LEAGUES = new Set(["PL","PD","SA","BL1","FL1","CL","DED","PPL","ELC","BSA"]);
const COOKIE = "pitchodds_session";
const json = (data, status = 200, headers = {}) => new Response(JSON.stringify(data), {
  status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...headers }
});
const hex = (bytes) => Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2,"0")).join("");
const randomHex = (n) => hex(crypto.getRandomValues(new Uint8Array(n)));
const sha256 = async (s) => hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
const passwordHash = async (password, salt) => {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({name:"PBKDF2",salt:Uint8Array.from(salt.match(/../g),x=>parseInt(x,16)),iterations:310000,hash:"SHA-256"},key,256);
  return hex(bits);
};
const tokenFrom = (request) => {
  const item = (request.headers.get("Cookie") || "").split(";").map(x=>x.trim()).find(x=>x.startsWith(COOKIE+"="));
  return item ? decodeURIComponent(item.slice(COOKIE.length+1)) : "";
};
const cookie = (token, age=2592000) => COOKIE+"="+encodeURIComponent(token)+"; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age="+age;
const safeUser = row => ({id:row.id,name:row.name,email:row.email});
const newId = () => randomHex(16);

async function auth(request, env, url) {
  if (!env.DB) return json({error:"D1 is not connected. Bind your PitchOdds database as DB."},503);
  const method=request.method, path=url.pathname;
  if (path==="/api/auth/me" && method==="GET") {
    const token=tokenFrom(request);
    if (!token) return json({user:null});
    const row=await env.DB.prepare("SELECT u.id,u.name,u.email FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=? AND s.expires_at>?").bind(await sha256(token),Date.now()).first();
    return json({user:row?safeUser(row):null});
  }
  if (path==="/api/auth/logout" && method==="POST") {
    const token=tokenFrom(request);
    if (token) await env.DB.prepare("DELETE FROM sessions WHERE token_hash=?").bind(await sha256(token)).run();
    return json({ok:true},200,{"Set-Cookie":cookie("",0)});
  }
  if ((path==="/api/auth/register" || path==="/api/auth/login") && method==="POST") {
    let body; try { body=await request.json(); } catch { return json({error:"Invalid form details."},400); }
    const email=String(body.email||"").trim().toLowerCase(), password=String(body.password||"");
    if (!/^\S+@\S+\.\S+$/.test(email)) return json({error:"Enter a valid email address."},400);
    if (password.length<8 || password.length>200) return json({error:"Password must be at least 8 characters."},400);
    let user;
    if (path.endsWith("/register")) {
      const name=String(body.name||"").trim().slice(0,80);
      if (name.length<2) return json({error:"Enter your full name."},400);
      const salt=randomHex(16), hash=await passwordHash(password,salt), id=newId();
      try {
        await env.DB.prepare("INSERT INTO users (id,name,email,password_hash,password_salt,created_at) VALUES (?,?,?,?,?,?)").bind(id,name,email,hash,salt,Date.now()).run();
      } catch (e) {
        if (String(e).toLowerCase().includes("unique")) return json({error:"An account with this email already exists. Please log in."},409);
        throw e;
      }
      user={id,name,email};
    } else {
      const row=await env.DB.prepare("SELECT id,name,email,password_hash,password_salt FROM users WHERE email=?").bind(email).first();
      if (!row || await passwordHash(password,row.password_salt)!==row.password_hash) return json({error:"Email or password is incorrect."},401);
      user=safeUser(row);
    }
    const token=randomHex(32), now=Date.now();
    await env.DB.prepare("INSERT INTO sessions (id,user_id,token_hash,expires_at,created_at) VALUES (?,?,?,?,?)").bind(crypto.randomUUID(),user.id,await sha256(token),now+2592000000,now).run();
    return json({user},200,{"Set-Cookie":cookie(token)});
  }
  return json({error:"Not found."},404);
}

async function matches(request, env, url) {
  if (request.method!=="GET") return json({error:"Method not allowed."},405,{Allow:"GET"});
  const league=String(url.searchParams.get("league")||"PL").toUpperCase();
  if (!LEAGUES.has(league)) return json({error:"Unsupported competition."},400);
  if (!env.FOOTBALL_DATA_TOKEN) return json({error:"Add FOOTBALL_DATA_TOKEN under Cloudflare Worker Settings → Variables and Secrets."},503);
  try {
    const response=await fetch("https://api.football-data.org/v4/competitions/"+league+"/matches",{headers:{"X-Auth-Token":env.FOOTBALL_DATA_TOKEN,Accept:"application/json"},cf:{cacheTtl:60,cacheEverything:true}});
    const body=await response.json().catch(()=>({}));
    if (!response.ok) return json({error:body.message||("football-data.org returned "+response.status)},response.status===429?429:response.status===403?403:502);
    return json({matches:Array.isArray(body.matches)?body.matches:[]},200,{"Cache-Control":"public, max-age=60, s-maxage=60"});
  } catch { return json({error:"Could not reach football-data.org. Please try again."},502); }
}

export default {
  async fetch(request, env) {
    const url=new URL(request.url);
    try {
      if (url.pathname==="/api/health") return json({ok:true,database:Boolean(env.DB),footballData:Boolean(env.FOOTBALL_DATA_TOKEN)});
      if (url.pathname==="/api/matches") return await matches(request,env,url);
      if (url.pathname.startsWith("/api/auth/")) return await auth(request,env,url);
      if (url.pathname.startsWith("/api/")) return json({error:"Not found."},404);
      if (env.ASSETS) return env.ASSETS.fetch(request);
      return new Response("PitchOdds assets are not configured.",{status:503});
    } catch (error) {
      console.error("PitchOdds request failed:",error);
      return json({error:"An unexpected server error occurred. Please try again."},500);
    }
  }
};
