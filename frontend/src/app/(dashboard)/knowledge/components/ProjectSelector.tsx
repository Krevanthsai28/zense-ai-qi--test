'use client';

/**
 * Project Selector Component
 */

import { useState, useEffect, useRef } from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Plus, FolderOpen, Trash2, Globe, ChevronDown, Check } from 'lucide-react';
import { listProjects, createProject, deleteProject } from '../api';
import type { Project } from '../types';

interface ProjectSelectorProps {
  selectedProject: string | null;
  onSelectProject: (projectId: string | null) => void;
}

export function ProjectSelector({
  selectedProject,
  onSelectProject,
}: ProjectSelectorProps) {
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(true);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [projectToDelete, setProjectToDelete] = useState<Project | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [newProject, setNewProject] = useState({
    externalId: '',
    name: '',
    description: '',
  });
  const [creating, setCreating] = useState(false);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  // Close dropdown when clicking outside
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setDropdownOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  useEffect(() => {
    loadProjects();
  }, []);

  async function loadProjects() {
    try {
      setLoading(true);
      const { projects } = await listProjects();
      setProjects(projects);
      
      // Auto-select Global Knowledge as default, fallback to first project
      if (!selectedProject && projects.length > 0) {
        const globalProject = projects.find(p => p.externalId === 'global');
        onSelectProject(globalProject ? 'global' : projects[0].externalId);
      }
    } catch (error) {
      console.error('Failed to load projects:', error);
    } finally {
      setLoading(false);
    }
  }

  async function handleCreateProject() {
    if (!newProject.externalId || !newProject.name) return;

    try {
      setCreating(true);
      await createProject(newProject);
      await loadProjects();
      onSelectProject(newProject.externalId);
      setDialogOpen(false);
      setNewProject({ externalId: '', name: '', description: '' });
    } catch (error) {
      console.error('Failed to create project:', error);
    } finally {
      setCreating(false);
    }
  }

  async function handleDeleteProject() {
    if (!projectToDelete) return;

    try {
      setDeleting(true);
      await deleteProject(projectToDelete.externalId);
      await loadProjects();
      // If we deleted the currently selected project, select the first available
      if (selectedProject === projectToDelete.externalId) {
        const remainingProjects = projects.filter(p => p.externalId !== projectToDelete.externalId);
        onSelectProject(remainingProjects.length > 0 ? remainingProjects[0].externalId : null);
      }
      setDeleteDialogOpen(false);
      setProjectToDelete(null);
    } catch (error) {
      console.error('Failed to delete project:', error);
    } finally {
      setDeleting(false);
    }
  }

  function openDeleteDialog(project: Project, e: React.MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    setProjectToDelete(project);
    setDeleteDialogOpen(true);
    setDropdownOpen(false);
  }

  function selectProject(projectId: string) {
    onSelectProject(projectId);
    setDropdownOpen(false);
  }

  const selectedProjectData = projects.find(p => p.externalId === selectedProject);

  return (
    <div className="flex items-center gap-2">
      {/* Custom Dropdown */}
      <div className="relative" ref={dropdownRef}>
        <Button
          variant="outline"
          role="combobox"
          aria-expanded={dropdownOpen}
          className="w-[250px] justify-between"
          onClick={() => setDropdownOpen(!dropdownOpen)}
          disabled={loading}
        >
          <div className="flex items-center gap-2 truncate">
            <FolderOpen className="h-4 w-4 text-foreground shrink-0" />
            <span className="truncate">
              {selectedProjectData?.name || 'Select project...'}
            </span>
          </div>
          <ChevronDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
        </Button>

        {dropdownOpen && (
          <div className="absolute z-50 mt-1 w-[320px] rounded-md border bg-popover shadow-lg animate-in fade-in-0 zoom-in-95">
            <div className="max-h-[300px] overflow-y-auto p-1">
              {projects.map((project) => (
                <div
                  key={project.id}
                  className="flex items-center justify-between gap-2 rounded-sm px-2 py-2 hover:bg-muted/50 cursor-pointer group"
                >
                  <div 
                    className="flex items-center gap-2 min-w-0 flex-1"
                    onClick={() => selectProject(project.externalId)}
                  >
                    <div className="flex h-4 w-4 items-center justify-center shrink-0">
                      {selectedProject === project.externalId ? (
                        <Check className="h-4 w-4 text-primary" />
                      ) : project.externalId === 'global' ? (
                        <Globe className="h-4 w-4 text-primary" />
                      ) : null}
                    </div>
                    <div className="flex flex-col min-w-0">
                      <span className="font-medium truncate">{project.name}</span>
                      <span className="text-xs text-muted-foreground">
                        {project.itemsCount} items • {project.connectorsCount} connectors
                      </span>
                    </div>
                  </div>
                  {project.externalId !== 'global' && (
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7 shrink-0 opacity-0 group-hover:opacity-100 text-muted-foreground hover:text-red-400 hover:bg-red-500/10 transition-opacity"
                      onClick={(e) => openDeleteDialog(project, e)}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogTrigger asChild>
          <Button variant="outline" size="icon" className="border-violet-500/30 hover:bg-violet-500/20 hover:border-violet-500/50 transition-all">
            <Plus className="h-4 w-4" />
          </Button>
        </DialogTrigger>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Create New Project</DialogTitle>
            <DialogDescription>
              Create a new project to organize your knowledge base.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 py-4">
            <div className="grid gap-2">
              <Label htmlFor="externalId">Project ID</Label>
              <Input
                id="externalId"
                placeholder="my-project"
                value={newProject.externalId}
                onChange={(e) =>
                  setNewProject({ ...newProject, externalId: e.target.value })
                }
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="name">Display Name</Label>
              <Input
                id="name"
                placeholder="My Project"
                value={newProject.name}
                onChange={(e) =>
                  setNewProject({ ...newProject, name: e.target.value })
                }
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="description">Description (optional)</Label>
              <Textarea
                id="description"
                placeholder="Project description..."
                value={newProject.description}
                onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) =>
                  setNewProject({ ...newProject, description: e.target.value })
                }
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialogOpen(false)} className="hover:bg-muted/80 transition-all">
              Cancel
            </Button>
            <Button onClick={handleCreateProject} disabled={creating} className="bg-violet-600 hover:bg-violet-500 text-white transition-all">
              {creating ? 'Creating...' : 'Create Project'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation Dialog */}
      <AlertDialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Project</AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to delete <strong>{projectToDelete?.name}</strong>? 
              This will permanently remove all knowledge items, connectors, and traceability data 
              associated with this project. This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDeleteProject}
              disabled={deleting}
              className="bg-red-600 hover:bg-red-500 text-white transition-all"
            >
              {deleting ? 'Deleting...' : 'Delete Project'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
