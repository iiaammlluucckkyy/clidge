import os

# The test suite signs in with dev tokens, which are off unless explicitly enabled.
os.environ['FLASK_ENV'] = 'development'
os.environ['ALLOW_DEV_TOKENS'] = 'true'
