import hashlib
import json

def generate_hash(data_dict):
    """Generate SHA-256 hash for a dictionary to detect changes."""
    # Ensure stable ordering
    data_str = json.dumps(data_dict, sort_keys=True, default=str)
    return hashlib.sha256(data_str.encode('utf-8')).hexdigest()
