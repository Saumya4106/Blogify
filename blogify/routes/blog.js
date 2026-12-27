const { Router } = require("express");
const { randomUUID } = require("crypto");
const multer = require("multer");
const path = require("path");

const Blog = require("../models/blog");
const Comment = require("../models/comment");

const router = Router();
const anonymousLikeCookieName = "blogify_visitor_id";
const visitorIdPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const storage = multer.diskStorage({
  destination: function (req, file, cb) {
    cb(null, path.resolve(`./public/uploads/`));
  },
  filename: function (req, file, cb) {
    const fileName = `${Date.now()}-${file.originalname}`;
    cb(null, fileName);
  },
});

const upload = multer({ storage: storage });

router.get("/add-new", (req, res) => {
  return res.render("addBlog", {
    user: req.user,
  });
});

router.get("/:id", async (req, res) => {
  const blog = await Blog.findById(req.params.id).populate("createdBy");
  if (!blog) {
    return res.sendStatus(404);
  }

  const comments = await Comment.find({ blogId: req.params.id }).populate(
    "createdBy"
  );
  const visitorId =
    req.cookies && req.cookies[anonymousLikeCookieName];
  const likerId = req.user
    ? `user:${req.user._id}`
    : typeof visitorId === "string" && visitorIdPattern.test(visitorId)
      ? `visitor:${visitorId}`
      : null;

  return res.render("blog", {
    user: req.user,
    blog,
    comments,
    error:
      req.query.error === "empty-comment"
        ? "Comment cannot be empty."
        : undefined,
    isOwner:
      Boolean(req.user) &&
      Boolean(blog.createdBy) &&
      blog.createdBy._id.toString() === req.user._id,
    hasLiked: Boolean(likerId && (blog.likedBy || []).includes(likerId)),
  });
});

router.post("/:id/like", async (req, res) => {
  let likerId;
  if (req.user) {
    likerId = `user:${req.user._id}`;
  } else {
    let visitorId =
      req.cookies && req.cookies[anonymousLikeCookieName];
    if (typeof visitorId !== "string" || !visitorIdPattern.test(visitorId)) {
      visitorId = randomUUID();
      res.cookie(anonymousLikeCookieName, visitorId, {
        httpOnly: true,
        sameSite: "lax",
        secure: process.env.NODE_ENV === "production",
        maxAge: 365 * 24 * 60 * 60 * 1000,
      });
    }
    likerId = `visitor:${visitorId}`;
  }

  const blog = await Blog.findOneAndUpdate(
    {
      _id: req.params.id,
      likedBy: { $ne: likerId },
    },
    {
      $addToSet: { likedBy: likerId },
      $inc: { likesCount: 1 },
    },
    { new: true }
  );

  if (!blog) {
    const existingBlog = await Blog.exists({ _id: req.params.id });
    if (!existingBlog) {
      return res.sendStatus(404);
    }

    return res.redirect(`/blog/${req.params.id}`);
  }

  return res.redirect(`/blog/${blog._id}`);
});

router.post("/:id/delete", async (req, res) => {
  if (!req.user) {
    return res.redirect("/user/signin");
  }

  const blog = await Blog.findOneAndDelete({
    _id: req.params.id,
    createdBy: req.user._id,
  });

  if (!blog) {
    return res.sendStatus(404);
  }

  await Comment.deleteMany({ blogId: blog._id });
  return res.redirect("/");
});

router.post("/comment/:blogId", async (req, res) => {
  if (!req.user) {
    return res.redirect("/user/signin");
  }

  const submittedContent = req.body && req.body.content;
  const content =
    typeof submittedContent === "string" ? submittedContent.trim() : "";
  if (!content) {
    return res.redirect(`/blog/${req.params.blogId}?error=empty-comment`);
  }

  await Comment.create({
    content,
    blogId: req.params.blogId,
    createdBy: req.user._id,
  });
  return res.redirect(`/blog/${req.params.blogId}`);
});

router.post("/", upload.single("coverImage"), async (req, res) => {
  const { title, body } = req.body;
  const blog = await Blog.create({
    body,
    title,
    createdBy: req.user._id,
    coverImageURL: `/uploads/${req.file.filename}`,
  });
  return res.redirect(`/blog/${blog._id}`);
});

module.exports = router;
