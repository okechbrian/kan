import { describe,it,expect } from "vitest";
import { boundedPostgresUrl } from "../src/lib/server-db";
describe("bounded Postgres I/O",()=>{
  it("bounds queries outside interactive transactions as well as pool/connect waits",()=>{
    const url=new URL(boundedPostgresUrl("postgresql://user:example@db.invalid/kan?sslmode=require"));
    expect(url.searchParams.get("socket_timeout")).toBe("15");expect(url.searchParams.get("pool_timeout")).toBe("10");
    expect(url.searchParams.get("connect_timeout")).toBe("10");expect(url.searchParams.get("connection_limit")).toBe("3");
    expect(url.searchParams.get("sslmode")).toBe("require");expect(url.pathname).toBe("/kan");
  });
  it("preserves explicitly configured limits and connection identity",()=>{
    const url=new URL(boundedPostgresUrl("postgresql://user:example@db.invalid/kan?socket_timeout=7&connection_limit=2&schema=books"));
    expect(url.searchParams.get("socket_timeout")).toBe("7");expect(url.searchParams.get("connection_limit")).toBe("2");
    expect(url.searchParams.get("schema")).toBe("books");expect(url.hostname).toBe("db.invalid");expect(url.username).toBe("user");
  });
});
