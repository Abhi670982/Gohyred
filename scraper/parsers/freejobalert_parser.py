import requests
from bs4 import BeautifulSoup
import logging
from typing import List, Dict, Any, Optional

logger = logging.getLogger("FreeJobAlertParser")

# Junk domains to skip when extracting links
JUNK_DOMAINS = [
    'whatsapp.com', 'telegram.org', 't.me', 'facebook.com',
    'instagram.com', 'twitter.com', 'x.com', 'youtube.com',
    'google.com', 'news.google', 'freejobalert.com'
]

def _is_junk_url(url: str) -> bool:
    if not url or not url.startswith('http'):
        return True
    low = url.lower()
    from urllib.parse import urlparse
    try:
        domain = urlparse(low).netloc
    except:
        return True
    return any(domain == d or domain.endswith(f".{d}") for d in JUNK_DOMAINS)

def _clean_text(text: str) -> str:
    """Remove encoding artifacts and normalize whitespace."""
    text = text.replace('\u2013', '-').replace('\u2014', '-').replace('\u00a0', ' ')
    text = text.replace('\u20b9', 'Rs.')
    return ' '.join(text.split()).strip()


class FreeJobAlertParser:
    BASE_URL = "https://www.freejobalert.com"

    def __init__(self):
        self.headers = {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
        }

    def fetch_home_page(self) -> str:
        try:
            response = requests.get(self.BASE_URL, headers=self.headers, timeout=10)
            response.raise_for_status()
            return response.text
        except Exception as e:
            logger.error(f"Failed to fetch {self.BASE_URL}: {e}")
            return ""

    def _get_section_siblings(self, soup: BeautifulSoup, heading_keywords: list):
        """
        Find the first h2/h3 whose text matches any of the keywords,
        then return all sibling elements until the next h2/h3.
        """
        for h in soup.find_all(['h2', 'h3', 'p', 'div', 'strong', 'span']):
            h_text = h.get_text(strip=True).lower()
            if len(h_text) < 60 and any(kw in h_text for kw in heading_keywords):
                if h.name in ['strong', 'span', 'b', 'font']:
                    h = h.find_parent(['p', 'div']) or h
                
                siblings = []
                nxt = h.find_next_sibling()
                while nxt:
                    if nxt.name in ['h2', 'h3']:
                        break
                    if nxt.name in ['p', 'div']:
                        n_text = nxt.get_text(strip=True).lower()
                        stop_kws = ['age limit', 'qualification', 'vacancy', 'important link', 'how to apply', 'selection process', 'important date', 'application fee']
                        if len(n_text) < 60 and nxt.find('strong') and any(sk in n_text for sk in stop_kws) and not any(kw in n_text for kw in heading_keywords):
                            break
                    siblings.append(nxt)
                    nxt = nxt.find_next_sibling()
                
                if siblings:
                    return siblings
        return []

    def _extract_table_from_siblings(self, siblings) -> Optional[list]:
        """Extract first table found in a list of siblings."""
        for s in siblings:
            if hasattr(s, 'name'):
                if s.name == 'table':
                    return self._parse_table(s)
                tbl = s.find('table') if s.name else None
                if tbl:
                    return self._parse_table(tbl)
        return None

    def _parse_table(self, tbl) -> list:
        """Parse a BS4 table element into list of row lists."""
        rows = []
        for tr in tbl.find_all('tr'):
            cols = [_clean_text(td.get_text(' ', strip=True)) for td in tr.find_all(['th', 'td'])]
            if any(cols):
                rows.append(cols)
        return rows

    def _extract_text_from_siblings(self, siblings) -> str:
        """Get combined text from siblings (for paragraph sections like fee)."""
        parts = []
        for s in siblings:
            if not hasattr(s, 'get_text'):
                continue
            # Skip alert widgets and promo divs
            cls = ' '.join(s.get('class', []))
            if 'alert' in cls or 'widget' in cls or 'promo' in cls:
                continue
            t = _clean_text(s.get_text(' ', strip=True))
            if t and len(t) > 5:
                parts.append(t)
        return ' '.join(parts)

    def _extract_links_from_siblings(self, siblings) -> list:
        """Extract labelled links from siblings, skipping junk/social links."""
        links = []
        seen_hrefs = set()
        for s in siblings:
            if not hasattr(s, 'find_all'):
                continue
            for a in s.find_all('a', href=True):
                href = a.get('href', '').strip()
                if not href or href == '#' or _is_junk_url(href):
                    continue
                if href in seen_hrefs:
                    continue
                seen_hrefs.add(href)
                label = ''
                parent_tr = a.find_parent('tr')
                if parent_tr:
                    first_td = parent_tr.find(['td', 'th'])
                    if first_td:
                        label = _clean_text(first_td.get_text(' ', strip=True))
                        label = label.replace('Click Here', '').replace('Click here', '').strip(' -:')
                
                if not label:
                    parent_p = a.find_parent(['p', 'li', 'td'])
                    if parent_p:
                        label = _clean_text(parent_p.get_text(' ', strip=True))
                        label = label.replace('Click Here', '').replace('Click here', '').replace('Apply Here', '').strip()
                        label = label.rstrip(':').strip(' -:')
                    else:
                        label = _clean_text(a.get_text(' ', strip=True))
                        
                if not label or label.lower() in ['click here', 'apply here']:
                    label = _clean_text(a.get_text(' ', strip=True)) or 'Link'
                links.append({'label': label, 'url': href})
        return links

    def _extract_table_by_heading(self, soup: BeautifulSoup, keywords: list) -> list:
        """Fallback to extract table rows when the heading itself is inside a table row (tr) instead of h2/h3."""
        for heading in soup.find_all(['span', 'td', 'strong', 'p', 'font', 'b']):
            text = heading.get_text(strip=True).lower()
            # Must strictly match one of the keywords
            if any(kw in text for kw in keywords) and len(text) < 50:
                tr = heading.find_parent('tr')
                if tr:
                    table_data = []
                    next_tr = tr.find_next_sibling('tr')
                    while next_tr:
                        row_text = next_tr.get_text(" ", strip=True).lower()
                        cells = next_tr.find_all(['td', 'th'], recursive=False)
                        if not cells: 
                            break
                        
                        # Stop if it's another major section heading row
                        stop_kws = ['age limit', 'qualification', 'vacancy', 'important link', 'how to apply', 'selection process', 'important date', 'application fee']
                        if len(cells) == 1 and any(sk in row_text for sk in stop_kws) and not any(kw in row_text for kw in keywords):
                            break
                            
                        cols = [_clean_text(td.get_text(" ", strip=True)) for td in cells]
                        if any(cols):
                            table_data.append(cols)
                        
                        next_tr = next_tr.find_next_sibling('tr')
                        
                    if table_data:
                        return table_data
        return []

    def fetch_job_details(self, url: str) -> Dict[str, Any]:
        details = {
            'apply_url': None,
            'notification_url': None,
            'official_url': None,
            'vacancy_table': [],
            'category_table': [],
            'extra_tables': [],
            'fee': None,
            'eligibility': None,
            'dates': None,
            'short_info': '',
            'important_links': [],
        }

        try:
            resp = requests.get(url, headers=self.headers, timeout=15)
            if resp.status_code != 200:
                return details

            soup = BeautifulSoup(resp.text, 'html.parser')

            # ─── 1. IMPORTANT DATES ──────────────────────────────────────────
            date_siblings = self._get_section_siblings(soup, ['important date', 'important dates'])
            date_items = []
            # Dates table: skip header row, skip non-date text
            date_items = []
            if date_siblings:
                tbl_data = self._extract_table_from_siblings(date_siblings)
                if tbl_data:
                    for row in tbl_data:
                        if len(row) >= 2:
                            event = row[0].strip()
                            date_val = row[1].strip()
                            # Skip header rows
                            if event.lower() in ('event', 'date', 'activity', 'particulars'):
                                continue
                            if 'refer notice' in date_val.lower():
                                continue
                            if event and date_val:
                                date_items.append(f"{event} : {date_val}")
                else:
                    raw = self._extract_text_from_siblings(date_siblings)
                    if raw and 'refer notice' not in raw.lower():
                        date_items.append(raw)
            else:
                date_table = self._extract_table_by_heading(soup, ['important date', 'important dates'])
                for row in date_table:
                    if len(row) >= 2:
                        event = row[0].strip()
                        date_val = row[1].strip()
                        if event.lower() in ('event', 'date', 'activity', 'particulars'):
                            continue
                        if 'refer notice' in date_val.lower():
                            continue
                        if event and date_val:
                            date_items.append(f"{event} : {date_val}")
                    elif row:
                        raw = row[0].strip()
                        if raw and 'refer notice' not in raw.lower():
                            date_items.append(raw)
            details['dates'] = date_items if date_items else None

            # ─── 2. APPLICATION FEE ──────────────────────────────────────────
            fee_siblings = self._get_section_siblings(soup, ['application fee', 'exam fee', 'application fees'])
            fee_items = []
            if fee_siblings:
                tbl_data = self._extract_table_from_siblings(fee_siblings)
                if tbl_data:
                    for row in tbl_data:
                        val = ' : '.join(row).strip()
                        if val and 'refer notice' not in val.lower():
                            fee_items.append(val)
                else:
                    raw = self._extract_text_from_siblings(fee_siblings)
                    if raw and 'refer notice' not in raw.lower() and len(raw) > 5:
                        fee_items.append(raw)
            else:
                fee_table = self._extract_table_by_heading(soup, ['application fee', 'exam fee', 'application fees'])
                for row in fee_table:
                    val = ' : '.join(row).strip()
                    if val and 'refer notice' not in val.lower():
                        fee_items.append(val)
            details['fee'] = {'items': fee_items} if fee_items else None

            # ─── 3. ELIGIBILITY (Age Limit + Qualification) ──────────────────
            elig_items = []

            age_siblings = self._get_section_siblings(soup, ['age limit', 'age criteria', 'age relaxation'])
            if age_siblings:
                tbl_data = self._extract_table_from_siblings(age_siblings)
                if tbl_data:
                    for row in tbl_data:
                        val = ' : '.join(row)
                        if val.strip():
                            elig_items.append(val)
                else:
                    raw = self._extract_text_from_siblings(age_siblings)
                    if raw:
                        elig_items.append(raw)
            else:
                age_table = self._extract_table_by_heading(soup, ['age limit', 'age criteria', 'age relaxation'])
                for row in age_table:
                    if len(row) > 1:
                        elig_items.append(' : '.join(row))
                    elif row:
                        elig_items.append(row[0])

            qual_siblings = self._get_section_siblings(soup, [
                'eligibility criteria', 'educational qualification', 'qualification criteria', 'qualification required'
            ])
            if qual_siblings:
                tbl_data = self._extract_table_from_siblings(qual_siblings)
                if tbl_data:
                    for row in tbl_data:
                        val = ' | '.join(row)
                        if val.strip():
                            elig_items.append(val)
                else:
                    raw = self._extract_text_from_siblings(qual_siblings)
                    if raw:
                        elig_items.append(raw)
            else:
                qual_table = self._extract_table_by_heading(soup, ['educational qualification', 'qualification criteria', 'qualification required', 'qualification'])
                for row in qual_table:
                    if len(row) > 1:
                        elig_items.append(' | '.join(row))
                    elif row:
                        elig_items.append(row[0])

            details['eligibility'] = {'items': list(dict.fromkeys(elig_items))} if elig_items else None

            # ─── 4. ALL SECTION TABLES (Vacancy, Category, Extra) ────────────
            SKIP_SECTIONS = [
                'how to apply', 'important instruction', 'selection process',
                'faq', 'important link', 'notify', 'what is', 'who can',
                'important date', 'application fee', 'age limit',
                'eligibility criteria', 'educational qualification',
            ]
            extra_tables = []
            seen_table_ids = set()
            heading_keywords = [
                'vacancy', 'post', 'qualification', 'eligibility',
                'important', 'date', 'fee', 'overview',
                'detail', 'age', 'limit', 'selection'
            ]

            for h in soup.find_all(['h2', 'h3']):
                h_text = h.get_text(strip=True)
                h_lower = h_text.lower()

                if any(sk in h_lower for sk in SKIP_SECTIONS):
                    continue

                if any(k in h_lower for k in heading_keywords):
                    nxt = h.find_next_sibling()
                    siblings = []
                    tbl = None
                    while nxt and nxt.name not in ['h2', 'h3']:
                        siblings.append(nxt)
                        if not tbl and hasattr(nxt, 'name'):
                            if nxt.name == 'table':
                                tbl = nxt
                            elif nxt.name in ['div', 'section']:
                                tbl = nxt.find('table') if hasattr(nxt, 'find') else None
                        nxt = nxt.find_next_sibling()
                    
                    if tbl:
                        tbl_id = id(tbl)
                        if tbl_id not in seen_table_ids:
                            seen_table_ids.add(tbl_id)
                            data = self._parse_table(tbl)
                            if data and len(data) > 1:
                                if 'vacancy' in h_lower or 'post-wise' in h_lower or 'post wise' in h_lower:
                                    if not details['vacancy_table']:
                                        details['vacancy_table'] = data
                                elif 'category' in h_lower and 'wise' in h_lower:
                                    if not details['category_table']:
                                        details['category_table'] = data
                                else:
                                    extra_tables.append({
                                        'title': _clean_text(h_text),
                                        'data': data
                                    })
                    else:
                        # Extract as text if no table
                        text_content = self._extract_text_from_siblings(siblings)
                        if text_content and len(text_content) > 10:
                            if 'age' in h_lower or 'eligibility' in h_lower or 'qualification' in h_lower:
                                if not details['eligibility']: details['eligibility'] = {'items': []}
                                if text_content not in details['eligibility']['items']:
                                    details['eligibility']['items'].append(text_content)
                            elif 'fee' in h_lower:
                                if not details['fee']: details['fee'] = {'items': []}
                                if text_content not in details['fee']['items']:
                                    details['fee']['items'].append(text_content)

            if not details['vacancy_table']:
                details['vacancy_table'] = self._extract_table_by_heading(soup, ['vacancy detail', 'post detail'])

            fallback_headings = [
                ('Category Details', ['category wise', 'category detail', 'category details']),
                ('Salary / Pay Scale', ['salary', 'pay scale', 'remuneration', 'stipend']),
                ('Selection Process', ['selection process', 'selection procedure']),
                ('Eligibility Details', ['eligibility detail', 'who can apply']),
            ]
            
            for title, kws in fallback_headings:
                if any(title.lower() in et['title'].lower() for et in extra_tables):
                    continue
                fallback_data = self._extract_table_by_heading(soup, kws)
                if fallback_data and fallback_data != details.get('vacancy_table'):
                    extra_tables.append({
                        'title': title,
                        'data': fallback_data
                    })

            details['extra_tables'] = extra_tables

            # ─── 5. IMPORTANT LINKS ──────────────────────────────────────────
            # The FreeJobAlert "Important Links" h2 sometimes has no direct siblings.
            # Scan the entire article body for properly-labelled non-junk links.
            LABEL_KEYWORDS = [
                'apply online', 'direct link to apply', 'apply here', 'apply now',
                'notification pdf', 'official notification', 'download notification',
                'official website', 'official site', 'registration link', 'login'
            ]
            important_links = []
            seen_hrefs: set = set()

            article = soup.find('article') or soup.find('main') or soup

            for a in article.find_all('a', href=True):
                href = a.get('href', '').strip()
                if not href or href == '#':
                    continue
                if _is_junk_url(href):
                    continue
                if href in seen_hrefs:
                    continue

                parent_tr = a.find_parent('tr')
                if parent_tr:
                    ctx_text = parent_tr.get_text(' ', strip=True)
                else:
                    parent_el = a.find_parent(['p', 'li'])
                    ctx_text = parent_el.get_text(' ', strip=True) if parent_el else a.get_text(strip=True)
                
                ctx_low = ctx_text.lower()
                
                # Only include links that have a meaningful label keyword
                if any(kw in ctx_low for kw in LABEL_KEYWORDS):
                    seen_hrefs.add(href)
                    
                    if parent_tr:
                        first_td = parent_tr.find(['td', 'th'])
                        label = _clean_text(first_td.get_text(' ', strip=True)) if first_td else _clean_text(ctx_text)
                    else:
                        label = _clean_text(ctx_text)
                        
                    # Remove generic "click here" or link text
                    label = label.replace('Click Here', '').replace('Click here', '')
                    label = label.replace('Apply Here', '').replace('here', '').strip()
                    label = label.rstrip(':').strip(' -:')
                    if not label:
                        label = _clean_text(a.get_text(strip=True)) or 'Link'
                    
                    important_links.append({'label': label, 'url': href})

            # Identify apply/notification/official urls from the collected links
            apply_url = None
            notification_url = None
            official_url = None

            for lnk in important_links:
                label_low = lnk['label'].lower()
                href = lnk['url']
                href_is_pdf = '.pdf' in href.lower()

                # apply_url must NOT be a PDF — PDFs are notification/offline-apply only
                if not apply_url and not href_is_pdf:
                    apply_kws = [
                        'apply online', 'direct link to apply', 'apply here', 'apply now', 
                        'registration link', 'login to apply', 'online application',
                        'admit card', 'hall ticket', 'call letter', 'download result',
                        'check result', 'score card', 'merit list'
                    ]
                    if any(kw in label_low for kw in apply_kws):
                        apply_url = href

                # notification_url — prefer explicit label, fallback to any PDF
                if not notification_url:
                    if any(kw in label_low for kw in ['notification pdf', 'official notification', 'download notification', 'official notification pdf', 'notification pdf']):
                        notification_url = href
                    elif href_is_pdf and not notification_url:
                        notification_url = href

                if not official_url and any(kw in label_low for kw in ['official website', 'official site']):
                    official_url = href

            details['apply_url'] = apply_url
            details['notification_url'] = notification_url
            details['official_url'] = official_url
            details['important_links'] = important_links


            # ─── 6. SHORT INFO from Overview table ───────────────────────────
            overview_siblings = self._get_section_siblings(soup, ['overview', 'brief information', 'short information'])
            if overview_siblings:
                tbl_data = self._extract_table_from_siblings(overview_siblings)
                if tbl_data:
                    info_parts = []
                    for row in tbl_data:
                        if len(row) >= 2:
                            key = row[0].lower()
                            val = row[1]
                            if any(k in key for k in ['organization', 'post name', 'total', 'vacancy', 'category', 'mode', 'post']):
                                info_parts.append(f"{row[0]}: {val}")
                    details['short_info'] = '; '.join(info_parts[:6])

            return details

        except Exception as e:
            logger.error(f"Failed to fetch details for {url}: {e}")
            return details


    def parse_jobs(self, existing_hashes=None) -> List[Dict[str, Any]]:
        jobs = []
        seen_hashes = set()
        if existing_hashes is None:
            existing_hashes = set()

        # 1. Fetch from homepage
        html = self.fetch_home_page()
        if html:
            soup = BeautifulSoup(html, 'html.parser')
            categories = ['Job Notifications', 'State Job Notifications']

            for heading in soup.find_all(['h1', 'h2', 'h3', 'div', 'span', 'strong', 'p']):
                text = heading.get_text(strip=True)
                if text in categories:
                    category = 'Latest Job' if text == 'Job Notifications' else 'State Job'
                    container = heading.find_parent('div', class_='gb-inside-container') or heading.find_parent('div')
                    if not container: continue

                    ul = container.find_next_sibling('ul') or container.find('ul')
                    if not ul:
                        wrapper = heading.find_parent('div', class_='gb-grid-column')
                        if wrapper:
                            ul = wrapper.find('ul')

                    a_tags = ul.find_all('a') if ul else container.find_all('a')

                    for a_tag in a_tags:
                        title = a_tag.text.strip()
                        if not title or title in categories or 'View More' in title:
                            continue
                        link = a_tag.get('href', '')
                        if link and not link.startswith('http'):
                            link = f"{self.BASE_URL}/{link.lstrip('/')}"
                        if not link: continue

                        source_hash = f"FreeJobAlert-{link}"
                        if source_hash in seen_hashes: continue
                        seen_hashes.add(source_hash)
                        if source_hash in existing_hashes: continue

                        details = self.fetch_job_details(link)
                        jobs.append({
                            'title': title,
                            'category': category,
                            'source_hash': source_hash,
                            'official_url': link,
                            **details
                        })

        # 2. Fetch from Latest Notifications page (Bank, SSC, UPSC, Defence etc.)
        try:
            r = requests.get(f"{self.BASE_URL}/latest-notifications/", headers=self.headers, timeout=15)
            if r.status_code == 200:
                soup = BeautifulSoup(r.text, 'html.parser')
                count = 0
                for tr in soup.find_all('tr'):
                    if count > 2000: break
                    cells = tr.find_all(['td', 'th'])
                    if len(cells) < 5: continue

                    a_tag = None
                    for a in tr.find_all('a'):
                        if 'Get Details' in a.get_text(strip=True):
                            a_tag = a
                            break
                    if not a_tag: continue

                    link = a_tag.get('href', '')
                    if link and not link.startswith('http'):
                        link = f"{self.BASE_URL}/{link.lstrip('/')}"
                    if not link: continue

                    source_hash = f"FreeJobAlert-{link}"
                    if source_hash in seen_hashes: continue
                    seen_hashes.add(source_hash)

                    if source_hash in existing_hashes:
                        count += 1
                        continue

                    board = cells[1].get_text(" ", strip=True)
                    post_name = cells[2].get_text(" ", strip=True).replace('\u2013', '-')
                    title = f"{board} {post_name}".strip()
                    if not title or len(title) < 5: continue

                    details = self.fetch_job_details(link)
                    jobs.append({
                        'title': title,
                        'category': 'Latest Job',
                        'source_hash': source_hash,
                        'official_url': link,
                        **details
                    })
                    count += 1
        except Exception as e:
            logger.error(f"Failed to fetch latest-notifications: {e}")

        return jobs
