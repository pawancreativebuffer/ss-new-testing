"use client";

/**
 * Messages — single screen with the legacy `MessageController` tab structure (CLAUDE.md §6,
 * Phase 7), each tab a contact table matching the legacy columns (Name · Last Message · Last
 * Activity · Status):
 *   • Staff Messages — teachers + admins (`messages`), "New Message"
 *   • Group Messages — staff groups + Firestore chat, "Create Group" / "New Message", row → chat
 *   • Admin Messages — school admins only (admin/school-admin), "New Message"
 * Clicking a row opens that conversation's chat dialog.
 */
import { useState } from "react";

import { ROLE } from "@/config/constants";
import { useAuth } from "@/providers/auth-provider";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { StaffGroupsTable } from "@/features/staff-groups";

import { MessagesContactTable } from "./messages-contact-table";

export function MessagesView() {
  const { user } = useAuth();
  const canSeeAdmin = user?.role === ROLE.SCHOOL_ADMIN;
  const [tab, setTab] = useState("staff");

  return (
    <Tabs value={tab} onValueChange={setTab} className="space-y-4">
      <TabsList>
        <TabsTrigger value="staff">Staff Messages</TabsTrigger>
        <TabsTrigger value="group">Group Messages</TabsTrigger>
        {canSeeAdmin ? (
          <TabsTrigger value="admin">Admin Messages</TabsTrigger>
        ) : null}
      </TabsList>

      <TabsContent value="staff">
        <MessagesContactTable
          audience="staff"
          nameHeader="Staff Name"
          searchPlaceholder="Search Staff"
          emptyLabel="No staff found."
        />
      </TabsContent>

      <TabsContent value="group">
        <StaffGroupsTable />
      </TabsContent>

      {canSeeAdmin ? (
        <TabsContent value="admin">
          <MessagesContactTable
            audience="admin"
            nameHeader="Staff Name"
            searchPlaceholder="Search Admin"
            emptyLabel="No admins found."
          />
        </TabsContent>
      ) : null}
    </Tabs>
  );
}
