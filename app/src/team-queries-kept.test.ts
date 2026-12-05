// FLOW-874: the company list read is the call site that drops the kept reads of a company the user no longer
// belongs to (FLOW-862). A listed answer drops the companies not in it; an answer with no payload drops nothing.
import { QueryClient } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MY_COMPANIES_KEY } from "./company-role-cache";
import { resetShownCompanyForTests, setShownCompany } from "./lib/company-header";
import { liveTeamApi, type TeamApi } from "./team-api";
import { myCompaniesQueryOptions } from "./team-queries";

const keep = vi.hoisted(() => vi.fn(() => Promise.resolve()));
vi.mock("./kept-reads", () => ({ keepKeptCompaniesFor: keep }));
const rpc = vi.hoisted(() => vi.fn());
vi.mock("./lib/supabase", () => ({ getSupabase: () => ({ rpc }) }));

const USER = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const COMPANY_A = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const COMPANY_B = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";

const company = (id: string, active: boolean) => ({ id, name: "Example Co", role: "owner", is_demo: false, active });

/** The read as the app runs it, with its cache entry in place (a signed-out user has none). */
async function readCompanies(api: TeamApi) {
  const client = new QueryClient();
  client.getQueryCache().build(client, { queryKey: [MY_COMPANIES_KEY, USER] });
  return { client, data: await myCompaniesQueryOptions(client, api, USER, false).queryFn() };
}

beforeEach(() => {
  resetShownCompanyForTests();
  setShownCompany(USER, COMPANY_A);
});

afterEach(() => {
  keep.mockClear();
  rpc.mockReset();
  resetShownCompanyForTests();
});

describe("the company list drops the kept reads of the companies it does not name (FLOW-874)", () => {
  it("a listed answer passes its companies", async () => {
    rpc.mockResolvedValue({ data: { active_id: COMPANY_A, role: "owner", companies: [company(COMPANY_A, true), company(COMPANY_B, false)] }, error: null });
    const { client } = await readCompanies(liveTeamApi);
    expect(keep).toHaveBeenCalledTimes(1);
    expect(keep).toHaveBeenCalledWith(client, USER, [COMPANY_A, COMPANY_B]);
  });

  it("an answer that names no company at all drops every company's", async () => {
    rpc.mockResolvedValue({ data: { active_id: null, role: null, companies: [] }, error: null });
    await readCompanies(liveTeamApi);
    expect(keep).toHaveBeenCalledWith(expect.anything(), USER, []);
  });

  it("an answer with no payload drops nothing", async () => {
    rpc.mockResolvedValue({ data: null, error: null });
    const { data } = await readCompanies(liveTeamApi);
    expect(data.companies).toEqual([]);
    expect(keep).not.toHaveBeenCalled();
  });
});
