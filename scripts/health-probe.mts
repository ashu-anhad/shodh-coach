// Calls the health route directly against the database in .env.local. Run: node --env-file=.env.local --import tsx scripts/health-probe.mts
import { GET } from "../src/app/api/health/route";

const res = await GET(new Request("http://localhost/api/health"));
console.log(res.status, await res.text());
process.exit(res.status === 200 ? 0 : 1);
