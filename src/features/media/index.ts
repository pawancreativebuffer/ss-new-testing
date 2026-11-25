/**
 * Public surface of the Media/Posts feature. The server-only service
 * (`./services/media.service`) is imported directly by route handlers/pages, never here.
 */
export { MediaWall } from "./components/media-wall";
export { MediaStudentsTable } from "./components/media-students-table";
export { StudentGallery } from "./components/student-gallery";

export {
  listFeedAction,
  recordViewsAction,
  mediaInsightsAction,
  mediaUploadersAction,
  mediaRoomOptionsAction,
  listStudentsMediaAction,
  listPostsAction,
  getStudentPostsAction,
  getPostAction,
  mediaStudentOptionsAction,
  mediaFilterStudentOptionsAction,
  uploadMediaAction,
  createPostAction,
  changePostStatusAction,
  deletePostAction,
  togglePostLikeAction,
  listCommentsAction,
  addCommentAction,
  deleteCommentAction,
  toggleCommentLikeAction,
} from "./actions";

export {
  feedQuerySchema,
  insightsQuerySchema,
  recordViewsSchema,
  createPostSchema,
  postListQuerySchema,
  changePostStatusSchema,
  addCommentSchema,
} from "./schemas";
export type {
  FeedPost,
  MediaInsights,
  InsightRow,
  StudentMediaItem,
  PostListItem,
  PostDetail,
  PostCommentItem,
  PostMediaFile,
} from "./types";
