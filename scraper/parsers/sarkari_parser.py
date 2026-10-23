import requests
from bs4 import BeautifulSoup
import logging
from typing import List, Dict, Any

logger = logging.getLogger("SarkariParser")

class SarkariParser:
    BASE_URL = "https://www.sarkariresult.com"

    def __init__(self):
        self.headers = {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.124 Safari/537.36'
        }

    def fetch_home_page(self) -> str:
        try:
            response = requests.get(self.BASE_URL, headers=self.headers, timeout=10)
            response.raise_for_status()
            return response.text
        except Exception as e:
            logger.error(f"Failed to fetch {self.BASE_URL}: {e}")
            return ""

    def fetch_job_details(self, url: str) -> Dict[str, Any]:
        details = {
            'apply_url': None,
            'notification_url': None,
            'official_url_real': None,
            'fee': None,
            'eligibility': None,
            'application_start': None,
            'application_end': None,
            'vacancy_table': [],
            'category_table': []
        }
        try:
            resp = requests.get(url, headers=self.headers, timeout=10)
            if resp.status_code != 200:
                return details
            soup = BeautifulSoup(resp.text, 'html.parser')

            # Find action links
            for a in soup.find_all('a'):
                text = a.get_text(strip=True).lower()
                href = a.get('href', '')
                if not href or 'sarkariresult' in href or not href.startswith('http'):
                    continue
                if 'apply online' in text or 'apply' == text or 'registration' in text:
                    if not details['apply_url']: details['apply_url'] = href
                elif 'download syllabus' in text or 'syllabus' == text:
                    if not details.get('syllabus_url'): details['syllabus_url'] = href
                elif 'download notification' in text or 'notification' == text:
                    if not details['notification_url']: details['notification_url'] = href
                elif 'official website' in text:
                    if not details['official_url_real']: details['official_url_real'] = href

            # Extract structured details
            fee_items = []
            date_items = []
            age_items = []

            for heading in soup.find_all(['h2', 'h3', 'div', 'b', 'strong', 'span', 'td', 'a']):
                text = heading.get_text(strip=True).lower()
                href = heading.get('href', '') if heading.name == 'a' else ''
                
                if heading.name == 'a' and href and not href.startswith('#'):
                    if 'sarkariresult.com' not in href and 'whatsapp.com' not in href and 'telegram.org' not in href:
                        if 'apply online' in text or 'apply' == text or 'registration' in text:
                            if not details['apply_url']: details['apply_url'] = href
                        elif 'download syllabus' in text or 'syllabus' == text:
                            if not details.get('syllabus_url'): details['syllabus_url'] = href
                        elif 'download notification' in text or 'notification' == text:
                            if not details['notification_url']: details['notification_url'] = href
                        elif 'admit card' in text or 'call letter' in text:
                            if not details.get('admit_card_url'): details['admit_card_url'] = href
                        elif 'download result' in text or 'result' == text or 'marks' in text:
                            if not details.get('result_url'): details['result_url'] = href
                        elif 'official website' in text:
                            if not details['official_url_real']: details['official_url_real'] = href

                if len(text) < 40:
                    if 'application fee' in text:
                        parent = heading.find_parent(['td', 'div'])
                        if parent and parent.find('ul'):
                            for li in parent.find('ul').find_all('li'):
                                val = li.get_text(" ", strip=True)
                                if 'refer notice' in val.lower(): continue
                                fee_items.append(val)
                    elif 'important date' in text:
                        parent = heading.find_parent(['td', 'div'])
                        if parent and parent.find('ul'):
                            for li in parent.find('ul').find_all('li'):
                                val = li.get_text(" ", strip=True)
                                if 'refer notice' in val.lower(): continue
                                date_items.append(val)
                    elif 'age limit' in text:
                        parent = heading.find_parent(['td', 'div'])
                        if parent and parent.find('ul'):
                            for li in parent.find('ul').find_all('li'):
                                age_items.append(li.get_text(" ", strip=True))
            
            # Helper to extract a table section
            def extract_table(heading_keyword):
                table_data = []
                for heading in soup.find_all(['h2', 'span', 'td']):
                    if heading_keyword in heading.get_text(strip=True).lower():
                        tr = heading.find_parent('tr')
                        if tr:
                            next_tr = tr.find_next_sibling('tr')
                            while next_tr:
                                row_text = next_tr.get_text(" | ", strip=True).lower()
                                
                                # Break conditions
                                if ('how to' in row_text or 
                                    'useful important links' in row_text or 
                                    'category wise' in row_text or 
                                    'vacancy details' in row_text or 
                                    'age limit' in row_text or
                                    'interested candidate' in row_text or
                                    'sarkari result' in row_text or
                                    'download the' in row_text or
                                    'official website' in row_text or
                                    'important information' in row_text or
                                    'before filling' in row_text):
                                    break
                                    
                                direct_cells = next_tr.find_all(['td', 'th'], recursive=False)
                                if len(direct_cells) > 25:
                                    next_tr = next_tr.find_next_sibling('tr')
                                    continue

                                cols = []
                                for td in direct_cells:
                                    if td.find('table'):
                                        clone = BeautifulSoup(str(td), 'html.parser')
                                        for nested_tbl in clone.find_all('table'):
                                            nested_tbl.decompose()
                                        cols.append(clone.get_text(" ", strip=True))
                                    else:
                                        cols.append(td.get_text(" ", strip=True))
                                
                                # Clean up Sarkari branding in cols
                                clean_cols = []
                                for col in cols:
                                    clean = col
                                    for term in ['Sarkari Result', 'SarkariResult', 'sarkari result', 'SARKARI RESULT']:
                                        clean = clean.replace(term, 'Our Portal')
                                    clean_cols.append(clean)
                                    
                                if any(clean_cols) and len(clean_cols) <= 25:
                                    table_data.append(clean_cols)
                                next_tr = next_tr.find_next_sibling('tr')
                        break
                return table_data

            details['vacancy_table'] = extract_table('vacancy details total')
            details['category_table'] = extract_table('category wise vacancy')

            # Short info
            details['short_info'] = ''
            for td in soup.find_all('td'):
                if 'short information' in td.get_text(strip=True).lower():
                    text = td.get_text(" ", strip=True)
                    for term in ['Short Information', 'Telegram', 'WhatsApp', 'Instagram', 'X', 'Threads', 'Facebook', 'Linkedin']:
                        text = text.replace(term, '')
                    details['short_info'] = text.strip()
                    break

            # Deduplicate items
            fee_items = list(dict.fromkeys(fee_items))
            date_items = list(dict.fromkeys(date_items))
            age_items = list(dict.fromkeys(age_items))

            details['fee'] = {'items': fee_items} if fee_items else None
            details['eligibility'] = {'items': age_items} if age_items else None
            details['dates'] = date_items if date_items else None

            return details
        except Exception as e:
            logger.error(f"Failed to fetch details for {url}: {e}")
            return details

    def parse_jobs(self, existing_hashes=None) -> List[Dict[str, Any]]:
        html = self.fetch_home_page()
        if not html:
            return []

        soup = BeautifulSoup(html, 'html.parser')
        jobs = []
        seen_hashes = set()
        if existing_hashes is None:
            existing_hashes = set()
        
        categories = ['Result', 'Admit Card', 'Latest Job']
        
        for heading in soup.find_all(['h1', 'h2', 'h3', 'div', 'span', 'strong']):
            text = heading.get_text(strip=True)
            if text in categories:
                category = text
                container = heading.find_parent('div', class_='gb-inside-container') or heading.find_parent('div')
                if not container: continue
                    
                for a_tag in container.find_all('a'):
                    title = a_tag.text.strip()
                    if not title or title in categories or 'View More' in title:
                        continue
                    link = a_tag.get('href', '')
                    if link and not link.startswith('http'): link = f"{self.BASE_URL}/{link.lstrip('/')}"
                    if not link: continue
                    
                    source_hash = f"{category}-{link}"
                    if source_hash in seen_hashes: continue
                    seen_hashes.add(source_hash)
                    
                    if source_hash in existing_hashes:
                        continue
                    
                    # Deep scrape details
                    details = self.fetch_job_details(link)
                    job_data = {
                        'title': title,
                        'category': category,
                        'source_hash': source_hash,
                        'official_url': link,
                        **details
                    }
                    jobs.append(job_data)
        return jobs
