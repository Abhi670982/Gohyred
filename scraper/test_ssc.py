import logging
from core.http_client import ResilientHTTPClient
from parsers.ssc import SSCParser
from core.hashing import generate_hash

logging.basicConfig(level=logging.INFO, format='%(levelname)s: %(message)s')

def test_ssc():
    logging.info("Initializing HTTP Client...")
    client = ResilientHTTPClient(delay=1, max_retries=1)
    
    logging.info("Initializing SSC Parser...")
    parser = SSCParser(client)
    
    logging.info("Discovering listings...")
    listings = parser.discover()
    
    logging.info(f"Found {len(listings)} potential listings.")
    
    if listings:
        logging.info("Sample extracted listing:")
        sample = listings[0]
        logging.info(sample)
        
        logging.info("Normalizing...")
        normalized = parser.normalize(sample)
        logging.info(normalized)
        
        logging.info("Hashing...")
        job_hash = generate_hash(normalized)
        logging.info(f"Generated Hash: {job_hash}")
        
    else:
        logging.info("No listings found or unable to connect.")

if __name__ == "__main__":
    test_ssc()
