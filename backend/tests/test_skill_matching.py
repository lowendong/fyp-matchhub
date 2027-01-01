import csv
import unittest

import numpy as np

from app.services import skill_list, suitability_engine as scoring


def encoder(similarity):
    """Give every project item the same MiniLM similarity to every student item."""
    def encode(items):
        return np.array([[1.0, 0.0] if item.startswith("need") else
                         [similarity, (1 - similarity ** 2) ** 0.5] for item in items])
    return encode


class SkillListTests(unittest.TestCase):
    def score(self, needed, owned):
        return skill_list.skill_list_score(scoring.clean_text(needed), scoring.clean_text(owned))

    def test_marks_for_each_kind_of_link(self):
        for needed, owned, expected in [
            ("React", "ReactJS", 100),
            ("Machine Learning", "ML", 100),
            ("UI/UX Design", "Figma", 80),
            ("PyTorch", "TensorFlow", 60),
            ("Figma", "UI/UX Design", 40),
            ("PyTorch", "Photography", 0),
            ("Java", "JavaScript", 0),
            ("Security", "Security guard", None),
        ]:
            with self.subTest(needed=needed, owned=owned):
                self.assertEqual(self.score(needed, owned), expected)

    def test_files_have_no_repeated_names_or_broken_links(self):
        owners, known, links = {}, set(), []
        for filename, title, link in [
            ("skills.csv", "Skill", "Also related to"),
            ("tools.csv", "Tool", "Skills it shows"),
        ]:
            with open(skill_list.DATA_FOLDER / filename, newline="", encoding="utf-8-sig") as file:
                for row in csv.DictReader(file):
                    if title == "Skill":
                        known.add(row[title])
                    links += [(row[title], target) for target in skill_list._split(row[link])]
                    for name in [row[title], *skill_list._split(row["Other names"])]:
                        owners.setdefault(scoring.clean_text(name), set()).add(row[title])
        self.assertEqual({name: titles for name, titles in owners.items() if len(titles) > 1}, {})
        self.assertEqual([pair for pair in links if pair[1] not in known], [])


class CutOffTests(unittest.TestCase):
    def test_score_below_cut_off_is_missing(self):
        result = scoring.calculate_category_match(["need abc"], ["something else"], encode=encoder(0.37))
        self.assertEqual((result["percentage"], result["matched_count"]), (0, 0))
        self.assertEqual((result["matched"], result["missing"]), ([], ["need abc"]))

    def test_score_at_cut_off_keeps_its_number(self):
        result = scoring.calculate_category_match(["need abc"], ["something else"], encode=encoder(0.38))
        self.assertEqual((result["percentage"], result["matched_count"], result["missing"]), (38, 1, []))

    def test_skill_list_is_used_before_the_model(self):
        same_vector = lambda items: np.ones((len(items), 2))
        result = scoring.calculate_item_level_matches(["java", "ui/ux design"], ["javascript", "figma"], encode=same_vector)
        self.assertEqual([match["score"] for match in result["matches"]], [0, 80])
        self.assertIsNone(result["matches"][0]["best_student_item"])


if __name__ == "__main__":
    unittest.main()
