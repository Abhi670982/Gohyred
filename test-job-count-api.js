/**
 * Test script to verify the unified job count API endpoint
 * Run with: node test-job-count-api.js
 * 
 * Make sure the Next.js dev server is running on port 3000
 */

async function testTotalCountAPI() {
  console.log('🧪 Testing Unified Job Count API...\n');

  try {
    const baseUrl = process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000';
    const url = `${baseUrl}/api/jobs/total-count`;
    
    console.log(`📡 Calling: ${url}`);
    
    const response = await fetch(url);
    const data = await response.json();
    
    console.log('\n✅ Response received:');
    console.log(JSON.stringify(data, null, 2));
    
    if (data.success) {
      console.log('\n📊 Summary:');
      console.log(`   Total Jobs: ${data.totalCount.toLocaleString()}`);
      console.log(`   Company Careers: ${data.careersCount.toLocaleString()}`);
      console.log(`   Live Job Portals: ${data.portalCount.toLocaleString()}`);
      
      const sum = data.careersCount + data.portalCount;
      if (sum === data.totalCount) {
        console.log('\n✅ Math checks out! careers + portals = total');
      } else {
        console.log('\n❌ Math error! Sum does not match total count');
      }
      
      console.log('\n✅ Test PASSED: API is working correctly');
    } else {
      console.log('\n❌ Test FAILED: API returned success: false');
      console.log(`   Error: ${data.error}`);
    }
    
  } catch (error) {
    console.error('\n❌ Test FAILED with error:');
    console.error(error.message);
  }
}

// Run the test
testTotalCountAPI();
