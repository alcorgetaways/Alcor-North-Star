import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { fetchActiveStaff } from "@/lib/staff";
import type { TeamTask } from "@/lib/team-tasks";

export const TASKS_KEY = ["team-tasks"] as const;

/** Every task the database lets this person read (RLS decides: own, delegated, in loop, reportees, heads, management). */
export function useTeamTasks(enabled = true) {
  return useQuery({
    queryKey: TASKS_KEY,
    enabled,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("manual_tasks")
        .select("*")
        .order("due_date")
        .order("created_at", { ascending: false })
        .limit(5000);
      if (error) throw error;
      return (data ?? []) as unknown as TeamTask[];
    },
  });
}

export function useStaff() {
  return useQuery({ queryKey: ["staff-names"], queryFn: fetchActiveStaff, staleTime: 300_000 });
}

export function useStaffEmails(enabled: boolean) {
  return useQuery({
    queryKey: ["staff-emails"],
    enabled,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("profiles")
        .select("id, email, full_name, reporting_manager_id, status")
        .eq("status", "active")
        .is("client_id", null)
        .order("full_name");
      if (error) throw error;
      return (data ?? []) as {
        id: string;
        email: string | null;
        full_name: string;
        reporting_manager_id: string | null;
        status: string;
      }[];
    },
  });
}

export function useDepartments() {
  return useQuery({
    queryKey: ["task-departments"],
    staleTime: 300_000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("pipelines")
        .select("id, name")
        .order("sort_order");
      if (error) throw error;
      return (data ?? []) as { id: string; name: string }[];
    },
  });
}

export type Template = {
  id: string;
  title: string;
  description: string | null;
  checklist: string[];
  priority: string;
  category: string | null;
  tags: string[];
  shared: boolean;
  created_by: string;
};
export function useTemplates() {
  return useQuery({
    queryKey: ["task-templates"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("manual_task_templates")
        .select("*")
        .order("title");
      if (error) throw error;
      return (data ?? []) as unknown as Template[];
    },
  });
}

export const TASK_FILES_BUCKET = "task-files";
