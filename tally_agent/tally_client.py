"""HTTP client for communicating with Tally ERP 9 / TallyPrime XML API."""

import requests
from .config import TALLY_URL


def post_to_tally(xml_data: str, tally_url: str = "") -> dict:
    """Send XML data to Tally via HTTP POST.

    Tally listens on its configured port (default 9000) for XML requests.

    Args:
        xml_data: Complete XML envelope string to send.
        tally_url: Override Tally URL (default: from config).

    Returns:
        dict with keys:
            - success (bool): Whether the import succeeded.
            - response (str): Raw response from Tally.
            - status_code (int): HTTP status code.
            - error (str): Error message if failed.
    """
    url = tally_url or TALLY_URL

    try:
        response = requests.post(
            url,
            data=xml_data.encode("utf-8"),
            headers={"Content-Type": "application/xml"},
            timeout=30,
        )

        response_text = response.text.strip()

        # Tally returns specific response patterns
        success = response.status_code == 200 and "CREATED" in response_text.upper()

        return {
            "success": success,
            "response": response_text,
            "status_code": response.status_code,
            "error": "" if success else _parse_tally_error(response_text),
        }

    except requests.ConnectionError:
        return {
            "success": False,
            "response": "",
            "status_code": 0,
            "error": f"Cannot connect to Tally at {url}. Ensure Tally is running with XML API enabled.",
        }
    except requests.Timeout:
        return {
            "success": False,
            "response": "",
            "status_code": 0,
            "error": f"Connection to Tally at {url} timed out.",
        }
    except requests.RequestException as e:
        return {
            "success": False,
            "response": "",
            "status_code": 0,
            "error": f"Request error: {str(e)}",
        }


def check_tally_connection(tally_url: str = "") -> bool:
    """Check if Tally is reachable and responding.

    Args:
        tally_url: Override Tally URL.

    Returns:
        True if Tally is reachable, False otherwise.
    """
    url = tally_url or TALLY_URL

    # Send a simple status request to Tally
    status_xml = """<ENVELOPE>
 <HEADER>
  <VERSION>1</VERSION>
  <TALLYREQUEST>Export</TALLYREQUEST>
  <TYPE>Data</TYPE>
  <ID>List of Companies</ID>
 </HEADER>
 <BODY>
  <DESC>
   <STATICVARIABLES>
    <SVEXPORTFORMAT>$$SysName:XML</SVEXPORTFORMAT>
   </STATICVARIABLES>
  </DESC>
 </BODY>
</ENVELOPE>"""

    try:
        response = requests.post(
            url,
            data=status_xml.encode("utf-8"),
            headers={"Content-Type": "application/xml"},
            timeout=10,
        )
        return response.status_code == 200
    except requests.RequestException:
        return False


def get_company_list(tally_url: str = "") -> list[str]:
    """Get list of companies open in Tally.

    Returns:
        List of company names, or empty list if Tally is not reachable.
    """
    url = tally_url or TALLY_URL

    request_xml = """<ENVELOPE>
 <HEADER>
  <VERSION>1</VERSION>
  <TALLYREQUEST>Export</TALLYREQUEST>
  <TYPE>Data</TYPE>
  <ID>List of Companies</ID>
 </HEADER>
 <BODY>
  <DESC>
   <STATICVARIABLES>
    <SVEXPORTFORMAT>$$SysName:XML</SVEXPORTFORMAT>
   </STATICVARIABLES>
  </DESC>
 </BODY>
</ENVELOPE>"""

    try:
        response = requests.post(
            url,
            data=request_xml.encode("utf-8"),
            headers={"Content-Type": "application/xml"},
            timeout=10,
        )
        if response.status_code == 200:
            import re
            companies = re.findall(r"<COMPANY>(.*?)</COMPANY>", response.text)
            return companies
    except requests.RequestException:
        pass

    return []


def get_ledger_list(company_name: str = "", tally_url: str = "") -> list[str]:
    """Get list of ledgers from Tally for the current/specified company.

    Returns:
        List of ledger names.
    """
    url = tally_url or TALLY_URL

    company_filter = f"<SVCURRENTCOMPANY>{company_name}</SVCURRENTCOMPANY>" if company_name else ""

    request_xml = f"""<ENVELOPE>
 <HEADER>
  <VERSION>1</VERSION>
  <TALLYREQUEST>Export</TALLYREQUEST>
  <TYPE>Data</TYPE>
  <ID>List of Ledgers</ID>
 </HEADER>
 <BODY>
  <DESC>
   <STATICVARIABLES>
    <SVEXPORTFORMAT>$$SysName:XML</SVEXPORTFORMAT>
    {company_filter}
   </STATICVARIABLES>
  </DESC>
 </BODY>
</ENVELOPE>"""

    try:
        response = requests.post(
            url,
            data=request_xml.encode("utf-8"),
            headers={"Content-Type": "application/xml"},
            timeout=15,
        )
        if response.status_code == 200:
            import re
            ledgers = re.findall(r"<LEDGERNAME>(.*?)</LEDGERNAME>", response.text)
            if not ledgers:
                ledgers = re.findall(r"<NAME>(.*?)</NAME>", response.text)
            return ledgers
    except requests.RequestException:
        pass

    return []


def _parse_tally_error(response_text: str) -> str:
    """Extract error message from Tally response."""
    import re
    # Look for common Tally error patterns
    error_match = re.search(r"<LINEERROR>(.*?)</LINEERROR>", response_text)
    if error_match:
        return error_match.group(1)

    error_match = re.search(r"<ERROR>(.*?)</ERROR>", response_text)
    if error_match:
        return error_match.group(1)

    if "FAILURE" in response_text.upper():
        return "Tally reported import failure. Check voucher data."

    return "Unknown error from Tally. Check XML format and ledger names."
