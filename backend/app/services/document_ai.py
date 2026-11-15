import json
import re
from io import BytesIO
from pathlib import Path


import pymupdf
import pytesseract
from PIL import Image
from docx import Document as DocxDocument
from google import genai
from google.genai import types
from pydantic import BaseModel, Field, ValidationError


from app.core.config import FREE_TIER_GEMINI_MODEL, gemini_project_key, get_settings




settings = get_settings()


if settings.tesseract_cmd:
    pytesseract.pytesseract.tesseract_cmd = settings.tesseract_cmd




class ExtractedStudentProfile(BaseModel):
    full_name: str | None = Field(default=None, description="Student full name")
    matric_number: str | None = Field(default=None, description="Student matric number or student ID")
    programme: str | None = Field(default=None, description="Student programme or degree name")
    cgpa: float | None = Field(default=None, ge=0, le=4.0, description="Student CGPA")
    email: str | None = Field(default=None, description="Student email address")
    tools_proficiency: str | None = Field(default=None, description="Tools, software, frameworks, or platforms used by the student")
    technical_skills: str | None = Field(default=None, description="Technical skills found from CV or transcript")
    completed_courses: str | None = Field(default=None, description="Completed courses extracted directly from transcript or CV")
    ai_summary: str | None = Field(default=None, description="Short summary of student's strengths")




def clean_text(text: str) -> str:
    text = text.replace("\x00", " ")
    text = re.sub(r"[ \t]+", " ", text)
    text = re.sub(r"\n{3,}", "\n\n", text)
    return text.strip()




def extract_pdf_text_with_pymupdf(file_bytes: bytes) -> str:
    document = pymupdf.open(stream=file_bytes, filetype="pdf")
    pages = []


    for page in document:
        pages.append(page.get_text("text"))


    return clean_text("\n".join(pages))




def ocr_pdf_with_tesseract(file_bytes: bytes) -> str:
    document = pymupdf.open(stream=file_bytes, filetype="pdf")
    pages_text = []


    for page in document:
        pix = page.get_pixmap(dpi=200)
        image_bytes = pix.tobytes("png")
        image = Image.open(BytesIO(image_bytes))
        text = pytesseract.image_to_string(image, lang="eng")
        pages_text.append(text)


    return clean_text("\n".join(pages_text))




def extract_docx_text(file_bytes: bytes) -> str:
    document = DocxDocument(BytesIO(file_bytes))
    paragraphs = [paragraph.text for paragraph in document.paragraphs]
    return clean_text("\n".join(paragraphs))




def extract_image_text_with_tesseract(file_bytes: bytes) -> str:
    image = Image.open(BytesIO(file_bytes))
    text = pytesseract.image_to_string(image, lang="eng")
    return clean_text(text)




def extract_text_from_file(filename: str, file_bytes: bytes) -> str:
    suffix = Path(filename).suffix.lower()


    print("STEP 1: Extracting text from:", filename)


    if suffix == ".pdf":
        print("STEP 2: Using PyMuPDF for normal PDF text extraction")
        normal_text = extract_pdf_text_with_pymupdf(file_bytes)
        print("STEP 3: PyMuPDF extracted characters:", len(normal_text))


        if len(normal_text) < 80:
            print("STEP 4: PDF text too short, using Tesseract OCR")
            ocr_text = ocr_pdf_with_tesseract(file_bytes)
            print("STEP 5: OCR extracted characters:", len(ocr_text))
            return ocr_text or normal_text


        print("STEP 4: Normal PDF text found, OCR skipped")
        return normal_text


    if suffix == ".docx":
        print("STEP 2: Extracting DOCX text")
        return extract_docx_text(file_bytes)


    if suffix in [".png", ".jpg", ".jpeg"]:
        print("STEP 2: Extracting image text using Tesseract OCR")
        return extract_image_text_with_tesseract(file_bytes)


    if suffix == ".txt":
        print("STEP 2: Extracting TXT text")
        return clean_text(file_bytes.decode("utf-8", errors="ignore"))


    raise ValueError("Unsupported file format. Please upload PDF, DOCX, TXT, PNG, JPG, or JPEG only.")




def fallback_rule_extraction(text: str) -> ExtractedStudentProfile:
    """
    This fallback is intentionally simple.
    It is only used when Gemini API fails or API key is missing.
    It does NOT hardcode courses.
    """
    print("Using fallback rule extraction")


    email_match = re.search(
        r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}",
        text
    )


    cgpa_match = re.search(
        r"\b(?:CGPA|GPA|PNGK)\s*[:\-]?\s*([0-4](?:\.\d{1,2})?)\b",
        text,
        re.IGNORECASE
    )


    matric_match = re.search(
        r"\b(2\d{7})\b",
        text
    )


    cgpa = None
    if cgpa_match:
        try:
            cgpa = float(cgpa_match.group(1))
        except ValueError:
            cgpa = None


    summary_parts = []


    if cgpa is not None:
        summary_parts.append(f"Student has an academic CGPA of {cgpa}.")


    summary_parts.append(
        "Gemini AI extraction was unavailable, so only basic profile fields were extracted using fallback rules."
    )


    fallback_profile = ExtractedStudentProfile(
       matric_number=matric_match.group(1) if matric_match else None,
       email=email_match.group(0) if email_match else None,
       cgpa=cgpa,
       ai_summary=" ".join(summary_parts),
    )


    return post_process_extracted_profile(fallback_profile)


def smart_title_case(text: str | None) -> str | None:
    if not text:
        return None


    small_words = {"and", "or", "of", "in", "on", "for", "to", "with", "the", "a", "an"}
    acronyms = {
        "AI", "API", "SQL", "UI", "UX", "UI/UX", "HTML", "CSS", "PHP", "IoT",
        "CGPA", "FYP", "OOP", "UML", "ERD", "DBMS", "OS"
    }


    words = text.strip().split()
    fixed_words = []


    for index, word in enumerate(words):
        clean_word = word.strip()


        if clean_word.upper() in acronyms:
            fixed_words.append(clean_word.upper())
        elif clean_word.lower() in small_words and index != 0:
            fixed_words.append(clean_word.lower())
        else:
            fixed_words.append(clean_word.capitalize())


    return " ".join(fixed_words)




def normalize_comma_list(value: str | None) -> str | None:
    if not value:
        return None


    parts = []
    raw_parts = value.replace("\n", ",").replace(";", ",").split(",")


    for item in raw_parts:
        item = item.strip()


        if not item:
            continue


        item = smart_title_case(item)


        if item and item.lower() not in [part.lower() for part in parts]:
            parts.append(item)


    return ", ".join(parts) if parts else None




def post_process_extracted_profile(profile: ExtractedStudentProfile) -> ExtractedStudentProfile:
    profile.full_name = smart_title_case(profile.full_name)
    profile.programme = smart_title_case(profile.programme)


    profile.tools_proficiency = normalize_comma_list(profile.tools_proficiency)
    profile.technical_skills = normalize_comma_list(profile.technical_skills)
    profile.completed_courses = normalize_comma_list(profile.completed_courses)


    return profile


def extract_with_gemini(text: str) -> ExtractedStudentProfile:
    api_key = gemini_project_key(settings)
    if not settings.chatbot_free_tier_confirmed or not api_key or settings.gemini_model != FREE_TIER_GEMINI_MODEL:
        return fallback_rule_extraction(text)


    print("Using Gemini AI extraction")


    client = genai.Client(api_key=api_key, vertexai=False)


    prompt = f"""
You are an intelligent AI extraction agent for a Final Year Project allocation system.


Your task:
Analyse all uploaded student documents together and extract a clean student profile.


Very important:
Do NOT simply copy uppercase text from the document.
Format names, programme, courses, skills, and tools in readable title case.
Example:
- OPERATING SYSTEMS -> Operating Systems
- SOFTWARE REQUIREMENTS ENGINEERING -> Software Requirements Engineering
- BACHELOR OF COMPUTER SCIENCE (SOFTWARE ENGINEERING) -> Bachelor of Computer Science (Software Engineering)


The text may contain one or multiple uploaded documents.
Each document may be separated by:
===== DOCUMENT: filename.pdf =====


You must analyse all documents together.


Rules for completed_courses:
1. Extract only courses related to Computer Science, Software Engineering, IT, AI, Data, Database, Programming, Web, Networking, Operating Systems, Algorithms, HCI, Software Testing, Requirements, System Design, IoT, Cybersecurity, or Mathematics useful for computing.
2. Do NOT include general university courses such as Entrepreneurship, Integrity, Anti-Corruption, Philosophy, Language, Co-Curriculum, or unrelated MPU/general studies courses.
3. Do NOT include grades, credit hours, semester labels, or course codes.
4. Use readable title case.
5. Return completed_courses as a comma-separated string.


Rules for technical_skills:
1. Infer useful technical skills from the completed computing-related courses.
2. Example:
   - Operating Systems -> Operating System Concepts
   - Algorithm Design and Analysis -> Algorithm Design, Problem Solving
   - Web Programming -> Web Development
   - Software Requirements Engineering -> Requirements Analysis
   - Database -> Database Design, SQL
   - Machine Learning -> Machine Learning, Data Analysis
3. Return technical_skills as a comma-separated string.
4. Do not include unrelated soft skills.


Rules for tools_proficiency:
1. Extract tools/frameworks/software explicitly mentioned in the document.
2. If tools are not directly mentioned, infer reasonable tools only from computing-related courses.
3. Example:
   - Web Programming -> HTML, CSS, JavaScript
   - Database -> SQL, MySQL
   - Machine Learning -> Python, Scikit-Learn
   - Software Engineering / Requirements -> UML, ERD, Figma
4. Return tools_proficiency as a comma-separated string.
5. Do not invent too many tools. Keep it realistic.


Rules for ai_summary:
1. Summarise the student's overall strengths based on all uploaded documents.
2. Mention CGPA if available.
3. Mention computing-related courses and inferred technical strengths.
4. Use 2 to 4 simple sentences.
5. Do not say Gemini is unavailable if Gemini extraction is working.


Fields:
- full_name: student name only, readable title case.
- matric_number: matric number/student ID only.
- programme: return null because programme must be selected manually by the user from the dropdown.
- cgpa: number between 0 and 4.0 only.
- email: student email only.
- tools_proficiency: comma-separated tools/frameworks/software.
- technical_skills: comma-separated technical skills.
- completed_courses: comma-separated computing-related course names only.
- ai_summary: short strength summary.


If a field is not found, return null.


Combined document text:
{text[:30000]}
"""


    try:
        response = client.models.generate_content(
            model=settings.gemini_model,
            contents=prompt,
            config=types.GenerateContentConfig(
                response_mime_type="application/json",
            ),
        )


        print("Gemini returned response")
        print(response.text)


        response_data = json.loads(response.text)
        profile = ExtractedStudentProfile.model_validate(response_data)


        return post_process_extracted_profile(profile)


    except Exception as error:
        print("========== GEMINI EXTRACTION ERROR ==========")
        print(type(error))
        print(error)
        print("============================================")
        return fallback_rule_extraction(text)




def extract_student_profile(text: str) -> dict:
    text = clean_text(text)


    try:
        extracted = extract_with_gemini(text)
    except ValidationError:
        extracted = fallback_rule_extraction(text)


    data = extracted.model_dump()
    data["extracted_text_preview"] = text[:2000]


    return data

