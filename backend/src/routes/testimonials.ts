import { Router } from "express";
import { z } from "zod";
import {
  createTestimonialGroup, deleteTestimonialGroup, duplicateTestimonialGroup, getTestimonialGroup,
  listTestimonialGroups, saveTestimonialGroup, selectHomeTestimonialGroup, testimonialGroupInput, testimonialId,
} from "../testimonials.js";

export const testimonialsRouter = Router();
const notFound = { error: "Testimonial group not found" };

testimonialsRouter.get("/", async (_req, res) => res.json(await listTestimonialGroups()));

testimonialsRouter.put("/homepage", async (req, res) => {
  const { id } = z.object({ id: testimonialId.nullable() }).parse(req.body);
  if (!(await selectHomeTestimonialGroup(id))) return void res.status(404).json(notFound);
  res.json({ id });
});

testimonialsRouter.get("/:id", async (req, res) => {
  const group = await getTestimonialGroup(testimonialId.parse(req.params.id));
  if (!group) return void res.status(404).json(notFound);
  res.json(group);
});

testimonialsRouter.post("/", async (req, res) => {
  res.status(201).json(await createTestimonialGroup(testimonialGroupInput.parse(req.body)));
});

testimonialsRouter.put("/:id", async (req, res) => {
  const group = await saveTestimonialGroup(testimonialId.parse(req.params.id), testimonialGroupInput.parse(req.body));
  if (!group) return void res.status(404).json(notFound);
  res.json(group);
});

testimonialsRouter.post("/:id/duplicate", async (req, res) => {
  const group = await duplicateTestimonialGroup(testimonialId.parse(req.params.id));
  if (!group) return void res.status(404).json(notFound);
  res.status(201).json(group);
});

testimonialsRouter.delete("/:id", async (req, res) => {
  await deleteTestimonialGroup(testimonialId.parse(req.params.id));
  res.json({ ok: true });
});
