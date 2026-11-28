import type { Course, Review } from "~/lib/types";

// Sample reviews. Names and texts are invented; real reviews come from enrolled learners (BR-12).
const NAMES = ["Aarav Sharma", "Diya Nair", "Kabir Reddy", "Ishita Gupta", "Rohan Iyer", "Neha Patel", "Siddharth Das", "Pooja Mehta", "Aditya Joshi", "Sneha Singh", "Manish Menon", "Ritu Kulkarni"];
const FIVE = [
  "Clear, structured and practical. I applied it to my own data the same week.",
  "Exactly what I needed at this stage of my PhD. The assignments made me do the work myself.",
  "The instructor explains the why, not just the clicks. My supervisor noticed the improvement.",
];
const FOUR = [
  "Very useful. I wish there were a few more worked examples, but the doubt support covered that.",
  "Good pace and good templates. The live Q&A was the best part.",
];

export function buildReviews(courses: Course[]): Review[] {
  const reviews: Review[] = [];
  courses.filter((c) => c.status === "published" && c.ratingCount > 0).forEach((course, ci) => {
    const count = 3 + (ci % 3);
    for (let i = 0; i < count; i++) {
      const five = (ci + i) % 4 !== 3;
      const name = NAMES[(ci * 5 + i * 3) % NAMES.length];
      reviews.push({
        id: `rv-${course.id}-${i + 1}`, courseId: course.id, authorName: name, rating: five ? 5 : 4,
        text: five ? FIVE[(ci + i) % FIVE.length] : FOUR[(ci + i) % FOUR.length],
        createdAt: `2026-${i % 2 ? "11" : "10"}-${String(2 + ((ci * 3 + i * 7) % 24)).padStart(2, "0")}T12:00:00.000Z`,
        status: "visible",
        reply: i === 0 && course.instructorIds[0] ? { by: course.instructorIds[0], text: "Thank you for the kind words. Keep posting your doubts under the lessons." } : undefined,
      });
    }
  });
  reviews.push({
    id: "rv-priya-c01", courseId: "c01", userId: "u-priya", authorName: "Priya Menon", rating: 5, status: "visible",
    text: "The supervisor-meeting routine alone was worth it. I finally have a plan for year one.", createdAt: "2026-10-29T09:00:00.000Z",
  });
  return reviews;
}
