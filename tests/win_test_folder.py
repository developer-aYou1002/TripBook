"""Only the owner may grant the PostgreSQL worker access to this disposable test tree."""
import csv
import os
import subprocess

def allow_test_profile(folder):
    # On elevated Windows runners, Python's 0700 temporary folder can be owned
    # by Administrators. PostgreSQL re-launches as the unprivileged current user.
    if os.name == 'nt':
        user = subprocess.check_output(['whoami.exe', '/user', '/fo', 'csv', '/nh'])
        sid = next(csv.reader(user.decode('ascii',errors='replace').splitlines()))[1]
        assert sid.startswith('S-1-') and sid[2:].replace('-','').isdigit()
        subprocess.run(['icacls.exe',str(folder),'/grant','*'+sid+':(OI)(CI)F'],check=True,stdout=subprocess.DEVNULL)
