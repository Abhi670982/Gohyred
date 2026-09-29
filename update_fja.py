import os

with open('scraper/parsers/freejobalert_parser.py', 'r', encoding='utf-8') as f:
    content = f.read()

start_idx = content.find('def fetch_job_details')
end_idx = content.find('def parse_jobs')

new_method = """    def fetch_job_details(self, url: str) -> Dict[str, Any]:
        details = {
            'apply_url': None,
            'notification_url': None,
            'official_url': None,
            'vacancy_table': None,
            'category_table': None,
            'extra_tables': [],
            'fee': None,
            'eligibility': None,
            'dates': None,
            'short_info': None
        }
        
        try:
            resp = self.session.get(url, timeout=15)
            if resp.status_code != 200:
                return details
            
            soup = BeautifulSoup(resp.text, 'html.parser')
            
            apply_url = None
            notification_url = None
            fee_items = []
            date_items = []
            age_items = []
            qual_items = []

            # 1. Important Links
            for a_tag in soup.find_all('a'):
                href = a_tag.get('href', '')
                lower_href = href.lower()
                text = a_tag.get_text(strip=True)
                if not text: continue
                
                tlow = text.lower()
                if ('apply' in tlow or 'registration' in tlow or 'click here' in tlow) and not apply_url:
                    apply_url = href
                elif ('notification' in tlow or '.pdf' in lower_href) and not notification_url:
                    notification_url = href
                    
                if 'syllabus' == tlow or 'download syllabus' in tlow:
                    if not details.get('syllabus_url'): details['syllabus_url'] = href
                if 'admit card' in tlow or 'call letter' in tlow:
                    if not details.get('admit_card_url'): details['admit_card_url'] = href
                if 'download result' in tlow or 'result' == tlow or 'marks' in tlow:
                    if not details.get('result_url'): details['result_url'] = href

            if apply_url and not details.get('apply_url'): details['apply_url'] = apply_url
            if notification_url and not details.get('notification_url'): details['notification_url'] = notification_url

            # 2. Extract specific lists (Fee, Age, Dates, Qualification)
            for heading in soup.find_all(['h2', 'h3', 'b', 'strong', 'span', 'td', 'p']):
                text = heading.get_text(strip=True).lower()
                if len(text) < 50:
                    target = None
                    if 'application fee' in text: target = fee_items
                    elif 'important date' in text or 'dates' in text: target = date_items
                    elif 'age limit' in text or 'age criteria' in text: target = age_items
                    elif 'qualification' in text or 'education' in text: target = qual_items
                    
                    if target is not None:
                        parent = heading.find_parent('td')
                        if parent and parent.find('ul'):
                            for li in parent.find('ul').find_all('li'):
                                val = li.get_text(" ", strip=True)
                                if target is date_items and 'refer notice' in val.lower(): continue
                                target.append(val)
                        else:
                            nxt = heading.find_next_sibling(['ul', 'table'])
                            if nxt:
                                if nxt.name == 'ul':
                                    for li in nxt.find_all('li'):
                                        val = li.get_text(" ", strip=True)
                                        if target is date_items and 'refer notice' in val.lower(): continue
                                        target.append(val)
                                elif nxt.name == 'table':
                                    for tr in nxt.find_all('tr'):
                                        tds = [td.get_text(" ", strip=True) for td in tr.find_all(['td', 'th'])]
                                        val = " : ".join(tds)
                                        if target is date_items and 'refer notice' in val.lower(): continue
                                        target.append(val)

            # 3. Extract dates from Tables
            for tbl in soup.find_all('table'):
                first_tr = tbl.find('tr')
                if not first_tr: continue
                header_cells = first_tr.find_all(['th', 'td'])
                
                for tr in tbl.find_all('tr'):
                    cells = tr.find_all(['td', 'th'])
                    
                    if len(cells) == 2:
                        c1 = cells[0].get_text(" ", strip=True)
                        c2 = cells[1].get_text(" ", strip=True)
                        if ('date' in c1.lower() or 'date' in c2.lower()) and 'refer notice' not in c1.lower() and 'refer notice' not in c2.lower():
                            if 'date' in c1.lower() and any(char.isdigit() for char in c2):
                                date_items.append(f"{c1} : {c2}")
                            elif 'date' in c2.lower() and any(char.isdigit() for char in c1):
                                date_items.append(f"{c2} : {c1}")
                    
                    elif len(cells) == len(header_cells) and len(cells) > 2:
                        for i, cell in enumerate(cells):
                            val = cell.get_text(" ", strip=True)
                            if any(char.isdigit() for char in val):
                                h_text = header_cells[i].get_text(" ", strip=True)
                                if 'date' in h_text.lower():
                                    event = cells[0].get_text(" ", strip=True)
                                    if event.lower() != 'date' and not any(char.isdigit() for char in event):
                                        if 'refer notice' not in val.lower():
                                            date_items.append(f"{event} {h_text} : {val}")
                                    else:
                                        if 'refer notice' not in val.lower():
                                            date_items.append(f"{h_text} : {val}")
                    
                    for cell in cells:
                        lines = cell.get_text("\n").split("\n")
                        for line in lines:
                            line = line.strip()
                            if 'date' in line.lower() and any(char.isdigit() for char in line) and len(line) < 100:
                                if 'refer notice' not in line.lower() and (':' in line or '-' in line):
                                    date_items.append(line)

            
            # Helper to extract a table section (new and old format support)
            def extract_table(heading_keyword):
                table_data = []
                # Support for new format: <h2/h3> -> <table>
                for heading in soup.find_all(['h2', 'h3', 'h4']):
                    if heading_keyword in heading.get_text(strip=True).lower():
                        tbl = heading.find_next_sibling('table')
                        if tbl:
                            for tr in tbl.find_all('tr'):
                                cols = [td.get_text(" ", strip=True) for td in tr.find_all(['td', 'th'])]
                                if any(cols): table_data.append(cols)
                            if table_data: return table_data

                # Support for old format: <span> inside <td>
                for heading in soup.find_all(['h2', 'span', 'td', 'strong', 'p']):
                    if heading_keyword in heading.get_text(strip=True).lower():
                        tr = heading.find_parent('tr')
                        if tr:
                            next_tr = tr.find_next_sibling('tr')
                            while next_tr:
                                row_text = next_tr.get_text(" | ", strip=True).lower()
                                
                                if ('how to' in row_text or 
                                    'useful important links' in row_text or 
                                    'category wise' in row_text or 
                                    ('vacancy' in row_text and heading_keyword != 'vacancy') or 
                                    'age limit' in row_text or
                                    'interested candidate' in row_text or
                                    'freejobalert' in row_text or
                                    'download the' in row_text or
                                    'official website' in row_text or
                                    'important information' in row_text or
                                    'before filling' in row_text or
                                    'buy' in row_text):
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
                                
                                clean_cols = []
                                for col in cols:
                                    clean = col
                                    for term in ['FreeJobAlert', 'freejobalert', 'FREEJOBALERT']:
                                        clean = clean.replace(term, 'Our Portal')
                                    clean_cols.append(clean)
                                    
                                if any(clean_cols) and len(clean_cols) <= 25:
                                    table_data.append(clean_cols)
                                next_tr = next_tr.find_next_sibling('tr')
                        if table_data: return table_data
                return table_data

            details['vacancy_table'] = extract_table('vacancy')
            details['category_table'] = extract_table('category')

            # Extract any remaining loose tables as extra_tables if they have headers
            extra_tables = []
            for i, tbl in enumerate(soup.find_all('table')):
                first_tr = tbl.find('tr')
                if first_tr:
                    tds = [td.get_text(strip=True).lower() for td in first_tr.find_all(['th', 'td'])]
                    if tds and 'post' in str(tds) and 'link' not in str(tds):
                        data = []
                        for tr in tbl.find_all('tr'):
                            cols = [td.get_text(" ", strip=True) for td in tr.find_all(['th', 'td'])]
                            if any(cols): data.append(cols)
                        if data and len(data) > 1 and data not in [details['vacancy_table'], details['category_table']]:
                            title_heading = tbl.find_previous_sibling(['h2', 'h3', 'h4'])
                            title = title_heading.get_text(strip=True) if title_heading else f"Details Table {i}"
                            extra_tables.append({'title': title, 'data': data})
            
            if extra_tables:
                details['extra_tables'] = extra_tables

            # Short info
            details['short_info'] = ''
            for tr in soup.find_all(['tr', 'p', 'div']):
                if 'brief information' in tr.get_text(strip=True).lower() or 'short information' in tr.get_text(strip=True).lower():
                    tds = tr.find_all('td')
                    if len(tds) >= 2:
                        text = tds[1].get_text(" ", strip=True)
                    else:
                        text = tr.get_text(" ", strip=True)
                        text = text.lower().replace('brief information:', '').replace('short information:', '')
                    for term in ['Short Information', 'Brief Information', 'Telegram', 'WhatsApp', 'Instagram', 'X', 'Threads', 'Facebook', 'Linkedin']:
                        text = text.replace(term, '')
                    details['short_info'] = text.strip()
                    break

            # Deduplicate items
            fee_items = list(dict.fromkeys(fee_items))
            date_items = list(dict.fromkeys(date_items))
            age_items = list(dict.fromkeys(age_items))
            qual_items = list(dict.fromkeys(qual_items))

            details['fee'] = {'items': fee_items} if fee_items else None
            # Combine age and qualification into eligibility
            eligibility_items = []
            if age_items: eligibility_items.extend(age_items)
            if qual_items: eligibility_items.extend(qual_items)
            details['eligibility'] = {'items': eligibility_items} if eligibility_items else None
            details['dates'] = date_items if date_items else None

            return details
        except Exception as e:
            logger.error(f"Failed to fetch details for {url}: {e}")
            return details
"""

new_content = content[:start_idx] + new_method + '\n\n    ' + content[end_idx:]
with open('scraper/parsers/freejobalert_parser.py', 'w', encoding='utf-8') as f:
    f.write(new_content)

print("Replacement done successfully.")
