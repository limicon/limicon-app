import { redirect } from "react-router";

/** Each form's submissions open from the Forms page: old links go there. */
export function loader() {
  throw redirect("/admin/forms");
}
