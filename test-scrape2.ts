import * as cheerio from 'cheerio';

async function testScrape() {
    const res = await fetch('https://www.sarkariresult.com/', {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/115.0.0.0 Safari/537.36',
      }
    });
    const html = await res.text();
    const $ = cheerio.load(html);

    let latestJobsDiv: any = null;
    let admissionDiv: any = null;

    $('.gb-inside-container').each((_, el) => {
        const headlines = $(el).find('.gb-headline').map((_, h) => $(h).text().trim().toLowerCase()).get();
        if (headlines.includes('latest job') || headlines.includes('latest jobs')) {
            latestJobsDiv = $(el);
        }
        if (headlines.includes('admission')) {
            admissionDiv = $(el);
        }
    });

    const jobLinks: { title: string, url: string, type: 'latest' | 'admission' }[] = [];
    
    // Extract Latest Jobs
    if (latestJobsDiv && latestJobsDiv.length > 0) {
      latestJobsDiv.find('a').each((_: any, el: any) => {
        const title = $(el).text().trim();
        let url = $(el).attr('href');
        
        if (title && url) {
          if (!url.startsWith('http')) {
            url = new URL(url, 'https://www.sarkariresult.com/').href;
          }
          const t = title.toLowerCase();
          if (!t.includes('view more') && !t.includes('latest job') && !url.includes('t.me') && !url.includes('youtube.com')) {
              jobLinks.push({ title, url, type: 'latest' });
          }
        }
      });
    }

    // Extract Admissions
    if (admissionDiv && admissionDiv.length > 0) {
      admissionDiv.find('a').each((_: any, el: any) => {
        const title = $(el).text().trim();
        let url = $(el).attr('href');
        
        if (title && url) {
          if (!url.startsWith('http')) {
            url = new URL(url, 'https://www.sarkariresult.com/').href;
          }
          const t = title.toLowerCase();
          if (!t.includes('view more') && !t.includes('admission') && !url.includes('t.me') && !url.includes('youtube.com')) {
              jobLinks.push({ title, url, type: 'admission' });
          }
        }
      });
    }

    console.log('Parsed Latest:', jobLinks.filter(j => j.type === 'latest').length);
    console.log('Parsed Admission:', jobLinks.filter(j => j.type === 'admission').length);
    console.log('Sample Latest:');
    console.log(jobLinks.filter(j => j.type === 'latest').slice(0, 5));
    console.log('Sample Admission:');
    console.log(jobLinks.filter(j => j.type === 'admission').slice(0, 5));
}
testScrape().catch(console.error);
