import { Redis } from '@upstash/redis';

const redis = new Redis({
  url: process.env.UPSTASH_REDIS_REST_URL,
  token: process.env.UPSTASH_REDIS_REST_TOKEN,
});

async function run() {
  await redis.del('govt_jobs:public:v6:ssr_initial_jobs');
  console.log('Cache cleared!');
}

run();
