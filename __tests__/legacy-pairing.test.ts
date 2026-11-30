import { afterEach, describe, expect, it, vi } from "vitest";
import { POST as join } from "../src/app/api/pair/join/route";
import { POST as rotate } from "../src/app/api/pair/rotate-code/route";

afterEach(()=>vi.unstubAllEnvs());
describe("legacy pairing credential shortcuts",()=>{
  it.each([["join",join],["rotate-code",rotate]] as const)("retires %s even with cached hashes or device credentials",async(path,handler)=>{
    vi.stubEnv("DATABASE_URL","");
    const response=await handler(new Request(`http://localhost/api/pair/${path}`,{method:"POST",headers:{authorization:"Bearer cached-device-token","Content-Type":"application/json"},body:JSON.stringify({shopCode:"OTHER-SHOP",pinHash:"cached-offline-verifier",shopId:"other-shop"})}));
    expect(response.status).toBe(410);expect(response.headers.get("cache-control")).toContain("no-store");
    const body=await response.json();expect(body).toHaveProperty("error","legacy_pairing_retired");expect(body).not.toHaveProperty("token");expect(body).not.toHaveProperty("snapshot");
  });
});
