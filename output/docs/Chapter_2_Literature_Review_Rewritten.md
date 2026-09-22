# CHAPTER 2: LITERATURE REVIEW

## 2.1 Introduction

This chapter reviews the concepts, existing systems, technical methods, and research findings that are relevant to the proposed Centralized FYP Allocation and Automated Matching System for the Faculty of Computer Science and Information Technology (FSKTM), Universiti Malaya. The review is written from a pre-development perspective. Its purpose is to establish what is already known, identify limitations in current approaches, select suitable technologies and algorithms, and justify the need for the proposed system.

Final Year Projects (FYPs) require students to integrate knowledge gained throughout their programme, apply technical and research skills, and work under academic supervision. Graduation-project supervision is therefore not only an administrative activity; it is part of a student's learning experience and professional preparation (Van der Marel et al., 2022). The quality of the project allocation process matters because an unsuitable match can create learning difficulties for the student, increase the supervisor's workload, and reduce the likelihood of successful project completion.

The allocation problem at FSKTM contains more than a simple choice of title. It involves lecturer-proposed projects, student-proposed projects, ranked student preferences, student profiles, supporting documents, project requirements, supervisor and collaborator reviews, project quotas, deadlines, and final academic approval. Consequently, the literature is reviewed across six connected areas: academic project management, student-project allocation, educational recommendation, document information extraction, semantic similarity, and constrained optimization. Human-AI interaction, fairness, security, communication, and web architecture are also considered because the proposed system will be used to support academic decisions involving personal and educational data.

## 2.2 Final Year Project Management and the Allocation Problem

Capstone and graduation projects are widely used to develop independent learning, problem-solving, professional communication, and the ability to integrate prior knowledge (Dutson et al., 1997; Van der Marel et al., 2022). Before this learning process begins, students must be connected with suitable projects and supervisors. This creates a many-to-one allocation problem: each student should receive at most one project, while a project or supervisor may accept one or more students up to a stated quota.

In a manual process, project titles may be circulated through documents, email, instant messaging, or informal discussion. Students then contact lecturers individually, while lecturers maintain their own application records. Such a process may appear manageable for a small cohort, but its weaknesses increase with the number of students, projects, criteria, and communication channels. Records can become duplicated or lost; students may receive inconsistent information; lecturers may compare applicants using different criteria; and the coordinator may not have an up-to-date view of title approval, demand, quota use, or allocation status. Research on management information systems shows that centralized information improves administrative access, coordination, and decision support compared with fragmented record keeping (Shah, 2014).

The Student-Project Allocation (SPA) literature formalizes allocation using students, projects, lecturers, preference lists, and capacity constraints. Abraham et al. (2007) and Manlove and O'Malley (2008) show that stable matching models can prevent situations in which a student and project would both prefer one another over their assigned outcomes. Later research demonstrates that maximizing the size of a stable allocation can become computationally difficult under richer preference structures (Manlove et al., 2022). These findings are important, but the FSKTM problem includes information that classical SPA models do not normally represent, such as technical skills, completed courses, tools, CGPA, document-derived experience, semantic project fit, and human review. The proposed system therefore requires both a suitability model for individual student-project pairs and a global allocation method for resolving competition and quotas.

## 2.3 Review of Existing Systems and Approaches

### 2.3.1 Manual and semi-digital allocation

The manual or semi-digital approach usually combines spreadsheets, forms, email, and messaging applications. Its main advantage is flexibility: academic staff can make exceptions and use their professional judgment without being restricted by software. However, the approach provides weak traceability because title versions, application evidence, decisions, and messages are distributed across different locations. A first-come, first-served decision may also be mistaken for fairness even though it ignores differences in project suitability and can disadvantage students who receive information or lecturer responses later.

Spreadsheets improve basic record keeping, but they do not automatically validate role permissions, prevent duplicate rankings, extract information from documents, explain project suitability, enforce all allocation constraints, or preserve a complete decision history. They also become difficult to maintain when several staff members update related data independently. For the proposed context, spreadsheets may remain useful for export and audit, but they are not sufficient as the main workflow platform.

### 2.3.2 Web-based project and supervision systems

Web-based student project management systems centralize records and allow users to access project information through a common interface. Chikwendu (2021) describes a web-based student project management approach intended to improve the administration of academic projects. Almeatani et al. (2019) similarly show that a thesis supervision system can support student-supervisor communication. These systems demonstrate the value of centralization, dashboards, and stored communication.

Nevertheless, project management and supervision systems commonly focus on activities after a student and supervisor have already been connected. Their main functions may include progress tracking, document submission, meetings, and feedback. They do not necessarily solve the earlier allocation problem, compare unstructured student evidence with technical project requirements, or optimize a cohort-wide assignment under quotas. A suitable FYP platform should connect pre-allocation and post-submission activities rather than treating title management, allocation, communication, and records as separate applications.

### 2.3.3 Stable matching and mathematical optimization

Stable matching is an established response to preference-based allocation. The Gale-Shapley algorithm guarantees a stable outcome for the classical two-sided matching problem (Gale & Shapley, 1962). SPA extensions include project and lecturer capacities and may consider preferences on one or both sides (Abraham et al., 2007; Manlove & O'Malley, 2008). Stability is valuable because it reduces justified dissatisfaction, but it does not automatically maximize skill fit, the number of first choices, or the quality of evidence used to form preferences.

Integer programming can represent exact constraints and objectives, and Manlove et al. (2022) use it to obtain optimal solutions for difficult SPA variants. Its strength is mathematical precision, but model design and computation can become complex when objectives combine semantic fit, academic evidence, project demand, and preference order. For a faculty-scale decision-support tool, a metaheuristic can provide a practical alternative when the aim is to search a large space of feasible assignments while retaining multiple scoring criteria.

### 2.3.4 Educational recommendation systems

Educational recommender systems reduce information overload by suggesting resources or opportunities that are relevant to a learner. A systematic review by Urdaneta-Ponte et al. (2021) found that content-based, collaborative, and hybrid methods are common in education. Learner profiling may use knowledge, competencies, interests, and previous learning evidence (Narimani & Barbera, 2024). These ideas are directly relevant to helping a student discover FYP titles that match their background.

However, recommendation and allocation are not identical. A recommender can show the same high-scoring project to many students, while an allocation system must decide who receives the limited places. Recommendation quality is evaluated at the individual level, whereas allocation must also satisfy cohort-level capacity and uniqueness constraints. The proposed solution therefore needs a two-stage design: semantic suitability analysis to support browsing and ranking, followed by constrained optimization to generate a feasible allocation suggestion.

### 2.3.5 Comparison of approaches

| Approach | Main strengths | Main limitations for the FSKTM use cases | Design implication |
|---|---|---|---|
| Email, messaging, and spreadsheets | Flexible and familiar; low initial cost | Fragmented records, inconsistent comparison, weak deadline and quota control, and limited traceability | Replace scattered workflow with a centralized database and role-based interface |
| Generic project or supervision portal | Centralized files, progress records, and communication | Often begins after assignment and does not perform semantic profiling or constrained allocation | Integrate title approval, applications, allocation, communication, and monitoring in one lifecycle |
| Stable matching | Respects preference structures and provides a formal fairness property | Usually depends on explicit preference lists and may omit skills, courses, tools, CGPA, and unstructured evidence | Retain ranked preferences but extend decisions with suitability evidence |
| Educational recommender | Personalizes project discovery and reduces information overload | Produces recommendations rather than a unique, quota-feasible cohort allocation | Use recommendation as input to, not a replacement for, allocation optimization |
| Proposed hybrid decision-support system | Combines profiles, semantic fit, ranked choices, quotas, explanations, and staff review | Requires data quality controls, bias monitoring, security, and validation | Use transparent component scores, constraint checks, audit records, and human approval |

The comparison reveals a functional gap between systems that organize information, systems that recommend relevant items, and systems that generate feasible allocations. The proposed system is needed because the FSKTM use cases require all three capabilities in a single controlled workflow.

## 2.4 Student Preference Ranking and Dual Application Pathways

Student preference is an essential expression of interest, but it should not be the only allocation criterion. A ranked list provides more information than a single application because the system can consider a student's next choice when a preferred project is full. Allowing five distinct choices provides a practical balance between student effort and allocation flexibility. The interface should prevent duplicate selections, show only eligible departmental titles, provide a suitability preview, and lock final rankings after the deadline. These controls improve data quality before optimization begins.

Preference rank can be transformed into an ordinal score, for example by assigning a higher score to Choice 1 than to Choice 5. This score should not dominate technical suitability. Otherwise, two students who both choose the same title first would still be indistinguishable even if one has much stronger prerequisite evidence. A balanced model should use rank as one factor and should disclose that receiving the first choice is not guaranteed because quotas and competing applications must also be considered.

The literature on SPA mainly assumes that students select from an existing set of projects. The proposed FSKTM system also requires a second pathway in which a student proposes an original title to as many as five preferred lecturers. That pathway changes the decision process. Instead of cohort-wide competition for a published title, the relevant supervisor must examine the proposal scope, student profile, potential collaborator, tools, description, expected outcome, similarity to previous titles, and AI-supported analysis. Approval should assign the student to the accepting supervisor and withdraw other pending submissions. Supporting both pathways in one database avoids duplicate allocation and allows the same identity, profile, document, communication, notification, and audit mechanisms to be reused.

## 2.5 AI-Assisted Student Profiling from Documents

### 2.5.1 Need for structured profiles

Students may provide relevant evidence in CVs, transcripts, portfolios, certificates, images, and proposal documents. Manually reading every file is time-consuming, and the presentation differs across students. A structured profile makes evidence comparable by representing fields such as programme, CGPA, technical skills, tools, completed courses, and experience. Learner-profiling research supports the use of academic and competency information for personalized educational recommendations (Narimani & Barbera, 2024).

The proposed system should not assume that all documents contain machine-readable text. A hybrid document-processing pipeline is more suitable. PDF text can first be extracted with PyMuPDF; DOCX content can be read with python-docx; and images or scanned PDFs can be processed with Tesseract optical character recognition. Tesseract is an established open-source OCR engine designed to recognize text from document images (Smith, 2007). File type, size, and content should be validated before processing.

### 2.5.2 Generative information extraction

After text extraction, the system must identify and normalize relevant fields. Traditional named entity recognition is effective for predefined entity types, but student documents contain varied layouts and domain-specific expressions (Li et al., 2022). Generative large language models can convert natural-language text into structured outputs and have become a significant direction in information extraction (Xu et al., 2024). For this project, an LLM service such as the Gemini API is suitable for producing a schema-constrained student profile and a short background summary from the extracted text.

Generative extraction also introduces risks. The model may infer a skill that was not present, merge evidence from the wrong section, or return an unsupported summary. Consequently, the extracted values must be treated as suggestions rather than authoritative facts. The interface should show the source document, auto-filled fields, and AI summary to the student, allow corrections before saving, and provide a manual-entry fallback if extraction fails. Deleting a document should also clear or recalculate data that was derived from it so stale evidence does not remain in the profile.

Data minimization is important because CVs and transcripts contain personal information. Only fields needed for suitability and allocation should be retained. Uploaded files should be protected by role-based authorization so that a lecturer can view documents only for relevant applicants. Processing logs should record success or failure without exposing sensitive document content.

## 2.6 Semantic Suitability Analysis and Duplicate-Title Detection

### 2.6.1 Limitations of exact keyword matching

Exact keyword matching is transparent but brittle. A project may require "web interface development" while a student's CV lists "React front-end application". The terms differ although the concepts are related. Conversely, short terms such as "C" can create false matches inside unrelated words. A useful analysis should therefore combine normalized exact matching for explicit technologies with semantic similarity for broader meaning.

Sentence-BERT (SBERT) produces sentence embeddings that can be compared efficiently using cosine similarity (Reimers & Gurevych, 2019). This is more suitable for repeated project comparison than applying a cross-encoder to every possible pair. The compact all-MiniLM-L6-v2 model is an appropriate candidate because MiniLM was designed to retain useful language representations with lower computational cost than larger transformer models (Wang et al., 2020). This trade-off is useful for a faculty web application that may run without dedicated server-class GPU hardware.

For a student vector s and project vector p, cosine similarity is:

`cos(s,p) = (s . p) / (||s|| ||p||)`

The result can be bounded and converted to a percentage. Cosine similarity measures the direction of vectors rather than their magnitude, making it suitable for comparing documents of different lengths. It does not prove academic suitability on its own; it is one signal within a multi-component score.

### 2.6.2 Component-based suitability score

The proposed suitability engine should separately compare required skills, preferred skills, tools, and prerequisite courses. It should also calculate an overall semantic-context score using the project title, description, expected outcome, and student profile. For each project requirement item, the closest student item can be identified from an embedding-similarity matrix. An exact or contained phrase match may receive full credit, while semantically related evidence receives a proportional score.

Let c_k be the score for component k and w_k be its weight. The overall suitability score is:

`Suitability = sum(w_k * c_k), where sum(w_k) = 1 and w_k >= 0.`

The component weights should be based on the information supplied for that project rather than one fixed weighting for every title. For example, a project that specifies four required skills, one preferred skill, two tools, and two prerequisite courses should place more evidence weight on its stated required skills than a project with no structured requirements. Preferred-skill evidence should not outweigh required-skill evidence merely because a lecturer entered a longer optional list. Missing components should be excluded and the remaining weights normalized.

The result should display more than one percentage. Students and lecturers should be able to see component scores, matched terms, missing or weak evidence, and the overall semantic score. This explanation supports informed ranking and review, while an incomplete profile should produce a limited-analysis warning rather than false precision.

### 2.6.3 Duplicate and similar title detection

The same embedding approach can assist the coordinator in checking lecturer-submitted and student-proposed titles against current and previous semesters. Exact duplicate detection should first normalize case, spacing, and punctuation. Semantic similarity can then identify paraphrased titles. A high similarity score is a review flag, not automatic evidence of plagiarism or duplication, because two projects may share a topic but differ in method, dataset, users, or expected outcome. The coordinator must be able to inspect the compared titles and make the final approval decision.

## 2.7 Multi-Criteria and Quota-Constrained Allocation

### 2.7.1 Allocation criteria and objective weighting

Suitability analysis answers how well one student matches one project. Allocation must compare applicants for the same limited place and produce a feasible cohort-wide result. Relevant criteria include required-skill match, preferred-skill match, tool match, course match, overall semantic suitability, CGPA when available, and ranked choice. Fixed weights selected without empirical justification may unintentionally encode the developer's preferences. An objective weighting method can reduce this problem.

The Entropy Weight Method (EWM) is derived from Shannon's information entropy (Shannon, 1948). Within the applicant group for a title, a criterion that varies across applicants provides more discrimination than a criterion on which every applicant has the same value. After normalizing the decision matrix, the entropy and weight of criterion j can be represented as:

`e_j = -k * sum(p_ij * ln(p_ij))`

`d_j = 1 - e_j`

`w_j = d_j / sum(d_j)`

where p_ij is the normalized value for applicant i under criterion j, k is a scaling constant, e_j is entropy, and d_j is information diversity. If all active criteria have zero diversity or there is only one applicant, equal weights provide a safe fallback. EWM does not determine whether a criterion is ethically or academically appropriate; staff must first approve the set of criteria. Its purpose is to derive data-sensitive weights within that approved set.

Rank preference should be handled carefully. A strong preference is important, but it should not erase a large suitability difference. One defensible design is to use EWM for evidence-based comparison and use preference only as a limited near-tie influence or final tie-breaker. The interface should expose the weights and component scores so lecturers can understand how a ranking was produced.

### 2.7.2 Genetic Algorithm for allocation search

The allocation search space grows rapidly because each student may have five choices plus an unmatched state. A Genetic Algorithm (GA) is suitable for exploring such a combinatorial space. Genetic algorithms evolve a population of candidate solutions using selection, crossover, and mutation (Holland, 1975). They do not guarantee the mathematical optimum, but they can obtain strong feasible solutions for complex multi-criteria problems within practical time.

In the proposed representation, a chromosome contains one gene per student. The gene stores one selected project from that student's submitted choices or a null value when no feasible choice is available. Candidate solutions should be repaired or penalized when they violate hard constraints. The two central constraints are:

`sum_j x_ij <= 1 for every student i`

`sum_i x_ij <= quota_j for every project j`

where x_ij equals 1 if student i is assigned to project j. Constraint handling is essential because a high-scoring but infeasible allocation is not useful (Deb, 2000).

The fitness function should first favor a larger number of matched students, then higher selection and allocation scores, and finally better preference outcomes. This lexicographic order prevents a small score improvement from being achieved by leaving avoidable students unmatched. Initial chromosomes can be sampled with higher probability for stronger student-project scores. Uniform crossover combines parent assignments, while mutation occasionally changes a student's project choice. After each operation, a repair procedure removes over-quota assignments and tries the student's next best available choice.

Running the GA several times also allows the system to calculate selection confidence: the proportion of strong candidate solutions in which a particular student-project pair is selected. This value should be labelled as algorithmic consistency, not probability of academic success. The final output should include suggested allocations, unmatched students, reasons, alternative choices where capacity remains, component scores, dynamic weights, and confidence. Authorized lecturers and the coordinator must be able to approve or modify the suggestion.

## 2.8 Fairness, Explainability, and Human-in-the-Loop Governance

Algorithmic consistency is not the same as fairness. Bias can enter through incomplete student documents, different opportunities to gain experience, inconsistent project descriptions, or criteria that act as proxies for protected characteristics (Mehrabi et al., 2021). A student with a concise CV should not be treated as lacking ability merely because less text was extracted. The system should therefore use academic and project-relevant evidence only, warn when evidence is missing, and avoid demographic variables in scoring.

Explainability is necessary because suitability and allocation affect an important academic outcome. Explainable AI research emphasizes that users need reasons they can understand and act upon (Gunning & Aha, 2019). The proposed interface should show which requirements were compared, the score for each component, the dynamic weight, the student's rank choice, quota status, and the main reasons for the suggestion. It should not display an unexplained single score.

Human-AI interaction guidelines recommend making system capabilities and limitations clear, supporting correction, and allowing users to recover from incorrect AI output (Amershi et al., 2019). These principles lead to several governance requirements. Students must be able to correct extracted profiles. Coordinators must review duplicate-title flags. Lecturers must review applicants and suggested allocations. Collaborators may provide feedback but should not receive unrelated student data. All final decisions and modifications should be stored with the responsible user and time. The AI agent and GA remain decision-support components; final academic authority remains with authorized staff.

Fairness should later be evaluated using operational measures such as percentage of matched students, distribution across choice ranks, number of unmatched students, allocation by programme or department where appropriate, quota utilization, frequency of staff overrides, and user-reported satisfaction. These measures do not prove fairness individually, but together they can reveal systematic problems that require policy or model adjustment.

## 2.9 Communication, Notifications, Collaborator Review, and Chatbot Support

Fragmented communication is one of the practical causes of missing records and slow decisions. A centralized messaging module should limit recipients to users who are connected through a title, proposal, or administrative role. Messages and collaborator feedback should be stored as project records. Notifications should be generated for relevant events, including title publication, deadlines, application updates, proposal approval or rejection, revision requests, and new messages. Read and unread states help users distinguish new actions from historical information.

The collaborator role is particularly important for student-proposed titles and industry-linked projects. A collaborator should be able to view only assigned proposals, submit feedback, and participate in the related discussion. The supervisor retains academic approval authority. This separation supports external participation without giving collaborators unnecessary access to faculty records.

An FYP chatbot can reduce repeated questions about ranking, submission steps, deadlines, application status, and matching explanations. However, a general language model may produce plausible but unsupported answers. Retrieval-Augmented Generation (RAG) combines generation with retrieved source material and can improve factual specificity and provenance compared with a parametric-only model (Lewis et al., 2020). Therefore, a later chatbot implementation should retrieve approved FYP rules, deadlines, help content, and role-authorized system data before generating a simple response. The chatbot should state when information is unavailable and direct decision-specific questions to the responsible coordinator or lecturer. Previous chat history may be displayed to the user, but access controls must prevent one user from retrieving another user's records.

## 2.10 Proposed Web Architecture and Technology Selection

The proposed solution requires a responsive interface for four major user groups, an API that separates business rules from presentation, a relational database for highly connected records, and Python support for AI and optimization. A three-tier web architecture is therefore suitable: a React presentation layer, a FastAPI service layer, and a MySQL relational data layer connected through SQLAlchemy. Communication between the browser and backend can follow REST principles using JSON resources (Fielding, 2000).

| Technology or method | Proposed responsibility | Suitability for this project |
|---|---|---|
| React and Vite | Role-based dashboards, forms, project browsing, ranking, analysis views, and notifications | Component reuse supports consistent interfaces across students, supervisors, coordinators, and collaborators; Vite supports rapid development and production builds |
| FastAPI and Pydantic | REST endpoints, validation, authorization, orchestration of AI and allocation services | Python integrates naturally with NLP, OCR, and optimization libraries; typed schemas and automatic API documentation support testing and maintainability |
| MySQL and SQLAlchemy | Users, roles, profiles, documents, titles, rankings, quotas, decisions, messages, and audit records | Relational constraints and transactions are appropriate for connected academic records; ORM separates domain models from raw SQL |
| PyMuPDF, python-docx, Pillow, and Tesseract | Text extraction from PDFs, DOCX files, scans, and images | A layered extraction pipeline supports the file types listed in the use cases and provides OCR fallback |
| Gemini API with structured output | Profile-field extraction and concise student summaries | Generative IE can map varied document text to a defined schema, subject to student verification and fallback rules |
| SBERT all-MiniLM-L6-v2, NumPy, and scikit-learn | Embeddings, cosine similarity, item-level matching, suitability analysis, and duplicate-title flags | Efficient semantic comparison captures related meaning beyond exact keywords while remaining practical for local batch scoring |
| Entropy Weight Method and Genetic Algorithm | Applicant-specific criterion weighting and quota-constrained allocation search | EWM reduces arbitrary fixed weights; GA supports multiple criteria, five ranked choices, unmatched states, and hard capacity constraints |
| JSON Web Token, password hashing, and role-based access control | Authentication and protected resource access | Stateless API authentication and role checks support separate permissions for students, supervisors, coordinators, and collaborators; RBAC is an established access-control model (Sandhu et al., 1996) |

This architecture also supports modular development. Authentication, title management, student profiles, document processing, suitability, ranking, allocation, messaging, notifications, and chatbot functions can be implemented and tested as separate services while sharing validated database entities. Configuration values such as database credentials, token secrets, email settings, and AI keys should be stored in environment variables rather than source code. Uploaded documents should be accessed through authorized endpoints instead of public file paths.

## 2.11 Research Gaps and Proposed Response

The literature identifies useful solutions for individual parts of the problem, but several gaps remain when they are applied to the complete FSKTM workflow.

| Research or practice gap | Consequence | Response proposed in this project |
|---|---|---|
| Existing project portals often manage supervision after allocation rather than the full pre-allocation lifecycle | Title approval, applications, and allocation remain fragmented | Centralize title submission, coordinator review, student pathways, allocation, communication, and records |
| Classical SPA models rely mainly on preference lists and capacities | Technical suitability and document evidence may be ignored | Add profile-based component scores and semantic comparison before global allocation |
| Educational recommenders suggest relevant items but do not guarantee unique, quota-feasible assignments | Many students may be recommended the same limited title | Combine recommendation-style suitability with GA-based constrained allocation |
| Student evidence is stored in unstructured and inconsistent documents | Manual review is slow and applicant comparison is inconsistent | Use hybrid text extraction, OCR, structured LLM extraction, and student verification |
| Exact keyword matching misses related technical concepts | Suitable projects may be undervalued and similar titles may be missed | Combine normalized phrase matching with SBERT embeddings and cosine similarity |
| Fixed scoring weights may be arbitrary across projects and applicant groups | A single policy can overemphasize irrelevant criteria | Use project-structure weights for suitability and entropy-derived weights for applicant comparison, with visible components |
| Automated scores can obscure bias or uncertainty | Users may over-trust a precise-looking percentage | Display evidence, missing data, weights, match explanations, and GA consistency; preserve human approval and overrides |
| Student-proposed titles and collaborator review are commonly separated from lecturer-title allocation | Duplicate records and conflicting assignments can occur | Support both pathways under one identity, profile, communication, and final-assignment model |
| General chatbots may provide unsupported policy answers | Users may act on incorrect deadlines or procedures | Ground answers in approved FYP information and role-authorized records, with clear limitations |

The central research contribution is therefore not a new algorithm in isolation. It is the design of an integrated and explainable decision-support workflow that connects unstructured student evidence, semantic suitability, ranked preferences, quota-constrained allocation, two application pathways, and human academic governance.

## 2.12 Conceptual Framework for the Proposed System

The reviewed literature supports an input-process-output framework with an explicit human-review loop.

Inputs include approved lecturer-posted titles, student-proposed titles, project requirements, quotas, student profiles, uploaded documents, five ranked preferences, deadlines, and staff decisions. Processing begins with document text extraction and student-verified profile generation. Semantic analysis then produces item-level and component-level suitability scores. For lecturer-posted titles, applicant criteria are compared, objective weights are derived, and the GA searches for a feasible cohort allocation. For student-proposed titles, the same profile and semantic evidence support supervisor and collaborator review rather than cohort-wide allocation. Duplicate-title checking, messages, notifications, and chatbot retrieval operate as supporting services.

Outputs include published titles, suitability explanations, ranking previews, suggested allocations, unmatched-student records, alternative choices, proposal decisions, collaborator feedback, notifications, and monitoring statistics. Human review surrounds the process: students correct extracted evidence; coordinators approve titles and monitor progress; lecturers review applicants and allocations; collaborators provide scoped feedback; and authorized academic staff confirm or modify final decisions. All significant actions should be written to an audit trail.

This framework directly addresses the identified problem. Centralization improves record completeness and coordination; semantic analysis improves the relevance of project discovery; constrained optimization improves feasibility and consistency; and human oversight protects academic judgment. The proposed system is therefore justified as a bridge between administrative workflow, educational recommendation, and formal allocation.

## 2.13 Chapter Summary

This chapter reviewed FYP management, SPA research, educational recommenders, document information extraction, semantic similarity, multi-criteria weighting, genetic optimization, human-AI interaction, communication, and web technologies. Existing approaches provide important building blocks but do not fully support the combined FSKTM requirements. Manual tools lack traceability, project portals may not solve allocation, recommenders do not enforce quotas, and classical matching models may not use detailed student evidence.

Based on the review, the proposed system should use a centralized role-based web architecture; hybrid PDF, DOCX, image, and OCR processing; LLM-assisted but student-verified profile extraction; SBERT and cosine similarity for suitability and duplicate-title support; project-sensitive and entropy-based component weighting; and a Genetic Algorithm for five-choice, quota-constrained allocation. Explanations, missing-data warnings, audit records, and academic approval are required so that AI remains a transparent support tool. These findings provide the technical and research foundation for the methodology and system design described in the following chapters.

# References for Chapter 2

Abraham, D. J., Irving, R. W., & Manlove, D. F. (2007). Two algorithms for the student-project allocation problem. *Journal of Discrete Algorithms, 5*(1), 73-90. https://doi.org/10.1016/j.jda.2006.03.006

Almeatani, M., Alotaibi, H., Alasmari, E., Meccawy, M., & Alghamdi, B. (2019). Thesis supervision mobile system for enhancing student-supervisor communication. *International Journal of Interactive Mobile Technologies, 13*(6), 4-14. https://doi.org/10.3991/ijim.v13i06.9533

Amershi, S., Weld, D., Vorvoreanu, M., Fourney, A., Nushi, B., Collisson, P., Suh, J., Iqbal, S., Bennett, P. N., Inkpen, K., Teevan, J., Kikin-Gil, R., & Horvitz, E. (2019). Guidelines for human-AI interaction. In *Proceedings of the 2019 CHI Conference on Human Factors in Computing Systems* (Paper 3, pp. 1-13). https://doi.org/10.1145/3290605.3300233

Chikwendu, U. U. (2021). Web-based student project management system: A TETFund institution-based research report. *International Journal of Current Science Research and Review, 4*(12). https://doi.org/10.47191/ijcsrr/v4-i12-05

Deb, K. (2000). An efficient constraint handling method for genetic algorithms. *Computer Methods in Applied Mechanics and Engineering, 186*(2-4), 311-338. https://doi.org/10.1016/S0045-7825(99)00389-8

Dutson, A. J., Todd, R. H., Magleby, S. P., & Sorensen, C. D. (1997). A review of literature on teaching engineering design through project-oriented capstone courses. *Journal of Engineering Education, 86*(1), 17-28. https://doi.org/10.1002/j.2168-9830.1997.tb00260.x

Fielding, R. T. (2000). *Architectural styles and the design of network-based software architectures* (Doctoral dissertation, University of California, Irvine). https://www.ics.uci.edu/~fielding/pubs/dissertation/top.htm

Gale, D., & Shapley, L. S. (1962). College admissions and the stability of marriage. *The American Mathematical Monthly, 69*(1), 9-15. https://doi.org/10.2307/2312726

Gunning, D., & Aha, D. W. (2019). DARPA's explainable artificial intelligence program. *AI Magazine, 40*(2), 44-58. https://doi.org/10.1609/aimag.v40i2.2850

Holland, J. H. (1975). *Adaptation in natural and artificial systems*. University of Michigan Press.

Lewis, P., Perez, E., Piktus, A., Petroni, F., Karpukhin, V., Goyal, N., Kuttler, H., Lewis, M., Yih, W., Rocktaschel, T., Riedel, S., & Kiela, D. (2020). Retrieval-augmented generation for knowledge-intensive NLP tasks. In *Advances in Neural Information Processing Systems 33* (pp. 9459-9474). https://proceedings.neurips.cc/paper/2020/hash/6b493230205f780e1bc26945df7481e5-Abstract.html

Li, J., Sun, A., Han, J., & Li, C. (2022). A survey on deep learning for named entity recognition. *IEEE Transactions on Knowledge and Data Engineering, 34*(1), 50-70. https://doi.org/10.1109/TKDE.2020.2981314

Manlove, D. F., Milne, D., & Olaosebikan, S. (2022). Student-project allocation with preferences over projects: Algorithmic and experimental results. *Discrete Applied Mathematics, 308*, 220-234. https://doi.org/10.1016/j.dam.2020.08.015

Manlove, D. F., & O'Malley, G. (2008). Student-project allocation with preferences over projects. *Journal of Discrete Algorithms, 6*(4), 553-560. https://doi.org/10.1016/j.jda.2008.07.003

Mehrabi, N., Morstatter, F., Saxena, N., Lerman, K., & Galstyan, A. (2021). A survey on bias and fairness in machine learning. *ACM Computing Surveys, 54*(6), Article 115, 1-35. https://doi.org/10.1145/3457607

Narimani, A., & Barbera, E. (2024). Extracting course features and learner profiling for course recommendation systems: A comprehensive literature review. *The International Review of Research in Open and Distributed Learning, 25*(1), 197-225. https://doi.org/10.19173/irrodl.v25i1.7419

Reimers, N., & Gurevych, I. (2019). Sentence-BERT: Sentence embeddings using Siamese BERT-networks. In *Proceedings of EMNLP-IJCNLP 2019* (pp. 3982-3992). https://doi.org/10.18653/v1/D19-1410

Sandhu, R. S., Coyne, E. J., Feinstein, H. L., & Youman, C. E. (1996). Role-based access control models. *Computer, 29*(2), 38-47. https://doi.org/10.1109/2.485845

Shah, M. (2014). Impact of management information systems on school administration: What the literature says. *Procedia - Social and Behavioral Sciences, 116*, 2799-2804. https://doi.org/10.1016/j.sbspro.2014.01.659

Shannon, C. E. (1948). A mathematical theory of communication. *Bell System Technical Journal, 27*(3), 379-423; *27*(4), 623-656. https://doi.org/10.1002/j.1538-7305.1948.tb01338.x

Smith, R. (2007). An overview of the Tesseract OCR engine. In *Proceedings of the Ninth International Conference on Document Analysis and Recognition* (pp. 629-633). https://doi.org/10.1109/ICDAR.2007.4376991

Urdaneta-Ponte, M. C., Mendez-Zorrilla, A., & Oleagordia-Ruiz, I. (2021). Recommendation systems for education: Systematic review. *Electronics, 10*(14), 1611. https://doi.org/10.3390/electronics10141611

Van der Marel, I., Munneke, L., & De Bruijn, E. (2022). Supervising graduation projects in higher professional education: A literature review. *Educational Research Review, 37*, 100462. https://doi.org/10.1016/j.edurev.2022.100462

Wang, W., Wei, F., Dong, L., Bao, H., Yang, N., & Zhou, M. (2020). MiniLM: Deep self-attention distillation for task-agnostic compression of pre-trained transformers. In *Advances in Neural Information Processing Systems 33* (pp. 5776-5788). https://proceedings.neurips.cc/paper/2020/hash/3f5ee243547dee91fbd053c1c4a845aa-Abstract.html

Xu, D., Chen, W., Peng, W., Zhang, C., Xu, T., Zhao, X., Wu, X., Zheng, Y., Wang, Y., & Chen, E. (2024). Large language models for generative information extraction: A survey. *Frontiers of Computer Science, 18*(6), Article 186357. https://doi.org/10.1007/s11704-024-40555-y
