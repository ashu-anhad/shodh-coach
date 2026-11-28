import type { Assignment, Course, Quiz, QuizQuestion } from "~/lib/types";

/*
 * Prototype quizzes and assignments. Every quiz lesson gets the same three sample questions about
 * good research habits, and every assignment lesson a short written brief. Real content is authored
 * in the studio (round 6) and stored in the database in step 2.
 */
function questions(quizId: string, topic: string): QuizQuestion[] {
  const o = (n: number, text: string) => ({ id: `${quizId}-o${n}`, text });
  return [
    {
      id: `${quizId}-q1`, type: "single",
      text: `What is the best first step when you apply "${topic}" to your own research?`,
      options: [o(1, "Write down your research question and check it against the lesson's method"), o(2, "Copy a published study's method without adapting it"), o(3, "Collect data first and plan afterwards"), o(4, "Ask someone else to do the work for you")],
      correct: [`${quizId}-o1`], explanation: "Start from your own research question so every later choice has a reason.",
    },
    {
      id: `${quizId}-q2`, type: "true_false",
      text: "At One Academy you are expected to do your own research work, with guidance and feedback.",
      options: [o(1, "True"), o(2, "False")], correct: [`${quizId}-o1`], explanation: "We teach and review. We never write your research for you.",
    },
    {
      id: `${quizId}-q3`, type: "multi",
      text: "Which of these are good research habits? Select all that apply.",
      options: [o(1, "Keep a dated research log"), o(2, "Record every source as you read it"), o(3, "Paste text without citing to save time"), o(4, "Plan the analysis before collecting data")],
      correct: [`${quizId}-o1`, `${quizId}-o2`, `${quizId}-o4`], explanation: "Logs, source records and a plan protect you at the viva and in review.",
    },
  ];
}

export function buildAssessments(courses: Course[]): { quizzes: Quiz[]; assignments: Assignment[] } {
  const quizzes: Quiz[] = [];
  const assignments: Assignment[] = [];
  for (const course of courses) {
    for (const lesson of course.sections.flatMap((s) => s.lessons)) {
      if (lesson.quizId) quizzes.push({ id: lesson.quizId, courseId: course.id, lessonId: lesson.id, title: lesson.title, passPct: 60, questions: questions(lesson.quizId, lesson.title.replace(/^Quiz:\s*/i, "")) });
      if (lesson.assignmentId) {
        assignments.push({
          id: lesson.assignmentId, courseId: course.id, lessonId: lesson.id, title: lesson.title, maxMb: 10,
          brief: `Apply this course to your own research. In 200 to 400 words, describe what you will do, why, and what you expect to find difficult. Attach a draft if you have one (PDF or DOCX, up to 10 MB).`,
          rubric: ["Clear link to your own research question", "Reasons given for each choice", "Honest about difficulties", "Concise and well organised"],
        });
      }
    }
  }
  return { quizzes, assignments };
}
